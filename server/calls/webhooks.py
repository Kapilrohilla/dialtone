"""Payloads of the outgoing call webhooks. Sending, signing, retries and the delivery log live in webhooks.dispatch;
an event goes to every active endpoint subscribed to it (Integrations → Webhooks).

- `call.disposition` (KAP-46): each time a call's disposition is set or changed (by the AI, the system or a person).
- `call.audit`: each time a call audit finishes (ready, skipped or error), automatic or re-run from the console.
"""
import logging

from webhooks.dispatch import emit, sign  # noqa: F401 (sign: kept for callers verifying signatures)
from webhooks.models import AUDIT, DISPOSITION

from .models import Call, DispositionChange

logger = logging.getLogger(__name__)

EVENT = DISPOSITION  # kept for older imports


def _call(call: Call) -> dict:
    return {"room": call.room, "caller": call.caller, "called": call.called, "started_at": call.started_at,
            "ended_at": call.ended_at}


def _agent(version) -> dict:
    snapshot = version.snapshot if version is not None and isinstance(version.snapshot, dict) else {}
    return {"id": snapshot.get("agent_id"), "name": snapshot.get("name"),
            "version": version.number if version is not None else None}


def _who(user) -> str | None:
    return (user.email or user.username) if user else None


def payload(call: Call, change: DispositionChange, previous: str) -> dict:
    return {
        "event": DISPOSITION,
        "call": _call(call),
        "agent": _agent(call.agent_version),
        "disposition": {"code": change.code, "name": change.name, "group": change.group, "fields": change.fields,
                        "source": change.source, "note": change.note, "changed_by": _who(change.changed_by)},
        "previous_code": previous or None,
        "at": change.created_at,
    }


def audit_payload(audit) -> dict:
    """The scorecard without evidence quotes: per area only the 1–5 score and its summary."""
    scores = audit.scores if isinstance(audit.scores, dict) else {}
    areas = {k: {"score": v.get("score"), "summary": v.get("summary", "")}
             for k, v in scores.items() if isinstance(v, dict)}
    return {
        "event": AUDIT,
        "call": _call(audit.call),
        "agent": _agent(audit.agent_version or audit.call.agent_version),
        "audit": {"id": audit.pk, "status": audit.status, "overall_score": audit.overall_score, "areas": areas,
                  "summary": audit.summary, "skipped_reason": audit.skipped_reason or None,
                  "error": audit.error or None, "model": audit.model, "rubric_version": audit.rubric_version,
                  "requested_by": _who(audit.created_by)},
        "at": audit.finished_at or audit.updated_at,
    }


def queue_disposition_event(call_id: int, change_id: int, previous: str) -> None:
    """After a disposition change commits: log and send the event to subscribed endpoints. Never raises."""
    try:
        call = Call.objects.select_related("agent_version").filter(pk=call_id).first()
        if call is None or call.workspace_id is None:
            return
        change = DispositionChange.objects.select_related("changed_by").get(pk=change_id)
        emit(call.workspace_id, DISPOSITION, payload(call, change, previous), call_id=call.pk)
    except Exception:
        logger.exception("webhook: could not queue %s for call %s", DISPOSITION, call_id)


def queue_audit_event(audit_id: int) -> None:
    """After an audit is stored in a final state: log and send the event to subscribed endpoints. Never raises."""
    from audits.models import CallAudit

    try:
        audit = (CallAudit.objects.select_related("call__agent_version", "agent_version", "created_by")
                 .filter(pk=audit_id).first())
        if audit is None or audit.status in CallAudit.ACTIVE:
            return
        emit(audit.workspace_id, AUDIT, audit_payload(audit), call_id=audit.call_id)
    except Exception:
        logger.exception("webhook: could not queue %s for audit %s", AUDIT, audit_id)
