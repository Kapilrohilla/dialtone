"""Scanning finished calls for caller questions: queued when a call report arrives (``CallReport.store``), run in
a background thread like call audits (the server has no worker queue), and re-run when a restart left one stuck.

Nothing here may break report ingest: ``queue_after_report`` runs after the report's transaction commits and
swallows every error.
"""
import hashlib
import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from django.conf import settings
from django.db import close_old_connections, transaction
from django.db.models import F
from django.utils import timezone

from aimodels.catalog import QUESTIONS
from aimodels.resolve import model_for
from audits import build as build_mod
from calls.models import Call

from . import ai, extract, grouping
from .models import QuestionAsk, QuestionScan

logger = logging.getLogger(__name__)

CALL_TIMEOUT_S = 60.0
STALE = timedelta(minutes=5)
MAX_ATTEMPTS = 3
SWEEP_BATCH = 20

NO_TRANSCRIPT, NO_CALLER = "no_transcript", "caller_said_nothing"
ERROR_NO_KEY = "Caller questions aren't set up yet. Ask an admin to add a Google API key."
ERROR_FAILED = "Couldn't read the questions in this call."


def caller_hash(call: Call) -> str:
    """The same caller across calls without storing the number: a keyed hash of its last 10 digits. A call without
    a number counts as its own caller."""
    digits = re.sub(r"\D", "", call.caller or "")[-10:]
    basis = f"n:{digits}" if digits else f"room:{call.room}"
    return hashlib.sha256(f"{settings.SECRET_KEY}|{basis}".encode()).hexdigest()


def _duration(call: Call) -> int | None:
    start = call.answered_at or call.started_at
    if not call.ended_at or not start:
        return None
    return max(0, int((call.ended_at - start).total_seconds()))


# -- queueing ----------------------------------------------------------------------------------------

def create(call: Call) -> QuestionScan | None:
    """A queued scan for the call, or None when it already has one."""
    scan, made = QuestionScan.objects.get_or_create(
        call=call, defaults={"workspace_id": call.workspace_id, "agent_version": call.agent_version})
    return scan if made else None


def queue_after_report(call_id: int) -> None:
    """After a report is stored: scan the call once. A re-sent report never scans again. Never raises."""
    try:
        call = Call.objects.filter(pk=call_id).first()
        if call is None or call.workspace_id is None or not settings.GOOGLE_API_KEY:
            return  # without a key nothing is queued; scan_caller_questions can backfill later
        scan = create(call)
        if scan is not None:
            start(scan.pk)
        sweep()
    except Exception:
        logger.exception("questions: could not queue a scan for call %s", call_id)


# -- the run -----------------------------------------------------------------------------------------

def _claim(scan_id: int) -> int | None:
    now = timezone.now()
    n = QuestionScan.objects.filter(pk=scan_id, status=QuestionScan.QUEUED).update(
        status=QuestionScan.RUNNING, attempts=F("attempts") + 1, updated_at=now)
    if not n:
        return None
    return QuestionScan.objects.values_list("attempts", flat=True).get(pk=scan_id)


def _set(scan_id: int, attempt: int, **fields) -> bool:
    fields["updated_at"] = timezone.now()
    return bool(QuestionScan.objects.filter(pk=scan_id, status=QuestionScan.RUNNING, attempts=attempt)
                .update(**fields))


def _ask(prompt: str, model: str) -> tuple[dict, dict]:
    last = None
    for _ in range(2):
        try:
            return ai.generate(extract.SYSTEM, prompt, extract.RESPONSE_SCHEMA, model, CALL_TIMEOUT_S)
        except Exception as e:  # noqa: BLE001 - retried once, then the scan's error
            last = e
            logger.info("questions: attempt failed (%s: %.300s)", type(e).__name__, e)
    raise last


def _embed(texts: list[str]) -> list[list[float]]:
    try:
        return ai.embed(texts)
    except Exception as e:  # noqa: BLE001 - grouping falls back to the same plain-English text
        logger.warning("questions: embedding failed (%s: %.300s); matching on text", type(e).__name__, e)
        return [[] for _ in texts]


def run(scan_id: int) -> None:
    """Runs one scan to the end. Never raises: any failure becomes the scan's error state."""
    attempt = _claim(scan_id)
    if attempt is None:
        return
    began = time.monotonic()
    try:
        scan = QuestionScan.objects.select_related("call__agent_version__agent", "workspace").get(pk=scan_id)
        call = scan.call
        inp = build_mod.build(call)
        if not inp.lines:
            _set(scan_id, attempt, status=QuestionScan.SKIPPED, skipped_reason=NO_TRANSCRIPT)
            return
        if not any(ln.speaker == "caller" for ln in inp.lines):
            _set(scan_id, attempt, status=QuestionScan.SKIPPED, skipped_reason=NO_CALLER)
            return
        if not settings.GOOGLE_API_KEY:
            _set(scan_id, attempt, status=QuestionScan.ERROR, error=ERROR_NO_KEY)
            return
        model = model_for(scan.workspace, QUESTIONS)
        data, tokens = _ask(extract.prompt_for(inp, call.agent_version), model)
        found = extract.parse(data, inp)
        gaps = [f for f in found if f.verdict != QuestionAsk.ANSWERED]
        vectors = _embed([f.text_en for f in gaps])
        t0 = call.answered_at or call.started_at or scan.created_at
        version = call.agent_version
        with transaction.atomic():
            QuestionAsk.objects.filter(scan=scan).delete()
            asks = [QuestionAsk.objects.create(
                scan=scan, call=call, workspace_id=scan.workspace_id, agent=version.agent if version else None,
                agent_version=version, caller_hash=caller_hash(call), text=f.text, text_en=f.text_en,
                category=f.category, agent_reply=f.agent_reply, at_s=f.at_s, line=f.line, gap=f.verdict,
                call_duration_s=_duration(call), embedding=v,
                asked_at=t0 + timedelta(seconds=f.at_s or 0),
            ) for f, v in zip(gaps, vectors)]
            if not _set(scan_id, attempt, status=QuestionScan.DONE, error="", found=len(found), model=model,
                        tokens_in=tokens["input"], tokens_out=tokens["output"]):
                transaction.set_rollback(True)
                return
        grouping.assign(asks)
        logger.info("questions: scan %s done in %.1f s, %d questions, %d gaps", scan_id, time.monotonic() - began,
                    len(found), len(gaps))
    except Exception:
        logger.exception("questions: scan %s failed", scan_id)
        try:
            if attempt < MAX_ATTEMPTS:
                _set(scan_id, attempt, status=QuestionScan.QUEUED)
            else:
                _set(scan_id, attempt, status=QuestionScan.ERROR, error=ERROR_FAILED)
        except Exception:
            logger.exception("questions: could not store the failure of %s", scan_id)


def _thread_main(scan_id: int) -> None:
    close_old_connections()
    try:
        run(scan_id)
    finally:
        close_old_connections()


_pool: ThreadPoolExecutor | None = None
_pool_lock = threading.Lock()


def _executor() -> ThreadPoolExecutor:
    global _pool
    with _pool_lock:
        if _pool is None:
            _pool = ThreadPoolExecutor(max_workers=max(1, settings.QUESTION_MAX_CONCURRENT),
                                       thread_name_prefix="questions")
        return _pool


def start(scan_id: int) -> None:
    """Runs the scan in the background pool. Tests replace this to run ``run`` inline."""
    _executor().submit(_thread_main, scan_id)


def sweep(limit: int = SWEEP_BATCH) -> int:
    """Queue again scans a restart left queued or running (or give up after MAX_ATTEMPTS); how many changed."""
    now = timezone.now()
    changed = 0
    for scan in QuestionScan.objects.filter(status__in=QuestionScan.ACTIVE, updated_at__lt=now - STALE) \
            .order_by("updated_at")[:limit]:
        same = QuestionScan.objects.filter(pk=scan.pk, status=scan.status, updated_at=scan.updated_at)
        if scan.attempts >= MAX_ATTEMPTS:
            changed += same.update(status=QuestionScan.ERROR, error=ERROR_FAILED, updated_at=now)
        elif same.update(status=QuestionScan.QUEUED, updated_at=now):
            changed += 1
            start(scan.pk)
    return changed
