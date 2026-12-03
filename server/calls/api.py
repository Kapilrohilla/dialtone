"""Console API: calls history, call detail, CSV export, live calls, dashboard and phone numbers.

Every queryset is scoped to the requester's workspace; calls whose workspace is still null are never
returned (ruling R18). LiveKit is reached only through `livekit_state` module attributes, so tests can
monkeypatch `fetch_livekit_state`, `transfer` and `end_call`.
"""

import csv
import io
import logging
import math
import re
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from asgiref.sync import async_to_sync
from django.conf import settings
from django.db.models import Count, F, Func, OuterRef, Subquery, Value
from django.http import Http404, HttpResponse, StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from outbound.api import trunk_data
from outbound.models import OutboundTrunk
from voiceagents.models import Agent
from workspaces.permissions import CanEdit, IsMember, workspace_for

from . import livekit_state
from . import feedback as call_feedback
from .models import Call, CallEvent, CallFeedback, Recording
from .numbers import same_number
from .dispositions import ChangeError, change_by_user
from .outcomes import GROUPS, NOT_REACHED, normalise
from .serializers import (
    _dict,
    _text,
    call_detail,
    call_row,
    captured_fields,
    duration_s,
    latest,
    outcome_data,
    recording_of,
    transcript,
)

logger = logging.getLogger(__name__)

IST = ZoneInfo("Asia/Kolkata")
PAGE_SIZE = 25
CSV_MAX_ROWS = 10_000
LIVE_TAIL = 50
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class _Base(APIView):
    """Members read; editors and up act."""

    def get_permissions(self):
        return [CanEdit()] if self.request.method not in ("GET", "HEAD", "OPTIONS") else [IsMember()]


def calls_of(request):
    return Call.objects.filter(workspace=workspace_for(request))


def with_audit_score(qs):
    """Adds `audit_score`: the current audit's overall score (0–100), None when the call isn't scored."""
    from audits.models import CallAudit

    current = CallAudit.objects.filter(call=OuterRef("pk"), is_current=True, status=CallAudit.READY)
    return qs.annotate(audit_score=Subquery(current.values("overall_score")[:1]))


# --- filters ----------------------------------------------------------------------------------------

def parse_date(value, name):
    if not DATE_RE.match(value or ""):
        raise ValidationError({name: ["Use a date like 2026-11-05."]})
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ValidationError({name: ["Use a date like 2026-11-05."]})


def day_start(d: date) -> datetime:
    """Midnight of `d` in Asia/Kolkata."""
    return datetime.combine(d, time.min, tzinfo=IST)


def _int(value, name, minimum=None):
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise ValidationError({name: ["Must be a whole number."]})
    if minimum is not None and n < minimum:
        raise ValidationError({name: [f"Must be at least {minimum}."]})
    return n


def _score(value, name):
    """An audit score filter (0–100), or None when not given."""
    if not value:
        return None
    n = _int(value, name, minimum=0)
    if n > 100:
        raise ValidationError({name: ["Must be at most 100."]})
    return n


def filtered_calls(request):
    """The workspace's calls with the list filters applied, newest first; 400 on a bad filter."""
    p = request.query_params
    qs = with_audit_score(calls_of(request).select_related("report", "recording", "agent_version"))
    q = p.get("q", "").strip()
    if digits := re.sub(r"\D", "", q):
        qs = qs.annotate(
            caller_digits=Func(F("caller"), Value(r"\D"), Value(""), Value("g"), function="regexp_replace")
        ).filter(caller_digits__contains=digits)
    if outcome := p.get("outcome", "").strip():
        if outcome not in GROUPS:
            raise ValidationError({"outcome": [f"Choose one of: {', '.join(GROUPS)}."]})
        qs = qs.filter(disposition_group=outcome)
    if disposition := p.get("disposition", "").strip():
        # A code from any list, or "none" for calls without a disposition.
        qs = qs.filter(disposition_code="") if disposition.lower() == "none" else qs.filter(
            disposition_code=normalise(disposition))
    if agent := p.get("agent", "").strip():
        qs = qs.filter(agent_version__agent_id=_int(agent, "agent"))
    if direction := p.get("direction", "").strip():
        if direction not in (Call.INBOUND, Call.OUTBOUND):
            raise ValidationError({"direction": ["Choose inbound or outbound."]})
        qs = qs.filter(direction=direction)
    if mood := p.get("mood", "").strip():
        qs = qs.filter(report__final_mood__iexact=mood)
    if city := p.get("city", "").strip():
        qs = qs.filter(report__data__outcome__city__icontains=city)
    score_min = _score(p.get("score_min", "").strip(), "score_min")
    score_max = _score(p.get("score_max", "").strip(), "score_max")
    if score_min is not None and score_max is not None and score_min > score_max:
        raise ValidationError({"score_min": ["The lowest score can't be above the highest."]})
    if score_min is not None:
        qs = qs.filter(audit_score__gte=score_min)
    if score_max is not None:
        qs = qs.filter(audit_score__lte=score_max)
    if p.get("from"):
        qs = qs.filter(started_at__gte=day_start(parse_date(p["from"], "from")))
    if p.get("to"):
        qs = qs.filter(started_at__lt=day_start(parse_date(p["to"], "to") + timedelta(days=1)))
    return qs.order_by(F("started_at").desc(nulls_last=True), "-id")


# --- calls ------------------------------------------------------------------------------------------

class CallListView(_Base):
    def get(self, request):
        qs = filtered_calls(request)
        page = _int(request.query_params.get("page", 1), "page", minimum=1)
        count = qs.count()
        offset = (page - 1) * PAGE_SIZE
        rows = [call_row(c) for c in qs[offset:offset + PAGE_SIZE]]
        return Response({"results": rows, "count": count, "page": page,
                         "pages": max(1, math.ceil(count / PAGE_SIZE))})


class CallDetailView(_Base):
    def get(self, request, room):
        call = get_object_or_404(
            with_audit_score(calls_of(request).select_related("report", "recording", "agent_version")), room=room)
        events = list(CallEvent.objects.filter(call=call).order_by("seq"))
        return Response(call_detail(call, events))


RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")
CHUNK = 64 * 1024


def byte_range(header: str, size: int):
    """(start, end) inclusive for a single `Range: bytes=…` header; None to send the whole file; "bad" when
    it can't be satisfied (416). Multi-range requests get the whole file (allowed by RFC 9110)."""
    m = RANGE_RE.match((header or "").strip())
    if not m or (not m.group(1) and not m.group(2)):
        return None
    first, last = m.group(1), m.group(2)
    if first:
        start = int(first)
        end = min(int(last), size - 1) if last else size - 1
        if start >= size or (last and int(last) < start):
            return "bad"
    else:  # suffix: the last N bytes
        n = int(last)
        if n == 0:
            return "bad"
        start, end = max(0, size - n), size - 1
    return start, end


def file_chunks(path, start: int, length: int):
    with open(path, "rb") as f:
        f.seek(start)
        while length > 0:
            chunk = f.read(min(CHUNK, length))
            if not chunk:
                return
            length -= len(chunk)
            yield chunk


def recording_filename(call) -> str:
    who = re.sub(r"\D", "", call.caller or "") or "call"
    when = timezone.localtime(call.started_at, IST).strftime("%Y-%m-%d-%H%M") if call.started_at else call.room
    return re.sub(r"[^A-Za-z0-9._-]", "", f"{who}-{when}.ogg")


class CallRecordingView(_Base):
    """The call's audio, members of its workspace only. Range requests for seeking (Safari needs them)."""

    def get(self, request, room):
        call = get_object_or_404(calls_of(request).select_related("recording"), room=room)
        rec = recording_of(call)
        if rec is None or rec.status != Recording.COMPLETE:
            raise Http404("This call has no recording.")
        path = rec.file()
        if path is None:
            logger.error("recording file missing", extra={"room": room, "path": rec.path})
            raise Http404("This call has no recording.")
        size = path.stat().st_size
        rng = byte_range(request.headers.get("Range", ""), size) if size else None
        if rng == "bad":
            response = HttpResponse(status=416)
            response["Content-Range"] = f"bytes */{size}"
        else:
            start, end = rng if rng else (0, size - 1)
            length = max(0, end - start + 1)
            body = [] if request.method == "HEAD" else file_chunks(path, start, length)
            response = StreamingHttpResponse(body, status=206 if rng else 200, content_type="audio/ogg")
            response["Content-Length"] = str(length)
            if rng:
                response["Content-Range"] = f"bytes {start}-{end}/{size}"
        response["Accept-Ranges"] = "bytes"
        response["Cache-Control"] = "private, no-store"
        disposition = "attachment" if request.query_params.get("download") == "1" else "inline"
        response["Content-Disposition"] = f'{disposition}; filename="{recording_filename(call)}"'
        return response


PHONE_LIKE = re.compile(r"^\+?[\d\s()-]+$")


def csv_cell(value):
    """Keep spreadsheet apps from running cell text as a formula (phone numbers stay as they are)."""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r") and not PHONE_LIKE.match(value):
        return "'" + value
    return value


class CallExportView(_Base):
    # Direction (KAP-49) goes last so existing columns keep their places in saved imports.
    HEADERS = ["When", "Caller", "Agent", "Outcome", "Disposition code", "Disposition", "Disposition set by",
               "Disposition fields", "Mood", "Duration", "Summary", "Score", "Direction"]

    def get(self, request):
        qs = filtered_calls(request)[:CSV_MAX_ROWS]
        buf = io.StringIO()
        buf.write("﻿")  # BOM so Excel reads UTF-8 (Devanagari) correctly
        writer = csv.writer(buf)
        writer.writerow(self.HEADERS)
        for call in qs:
            row = call_row(call)
            when = timezone.localtime(call.started_at, IST).strftime("%Y-%m-%d %H:%M") if call.started_at else ""
            duration = row["duration_s"]
            fields = "; ".join(f"{k}: {v}" for k, v in (call.disposition_fields or {}).items())
            writer.writerow([csv_cell(v) for v in (
                when, row["caller"], row["agent_name"] or "", row["outcome"], call.disposition_code,
                call.disposition_name, SOURCE_LABELS.get(call.disposition_source, ""), fields, row["mood"],
                "" if duration is None else duration, row["summary"],
                "" if row["audit_score"] is None else row["audit_score"], call.get_direction_display(),
            )])
        response = HttpResponse(buf.getvalue().encode("utf-8"), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="calls.csv"'
        return response


SOURCE_LABELS = {"ai": "AI", "system": "System", "user": "Person"}


class CallDispositionView(_Base):
    """A person changes the call's disposition; the change is added to its history."""

    def post(self, request, room):
        call = get_object_or_404(calls_of(request).select_related("agent_version"), room=room)
        data = request.data if isinstance(request.data, dict) else {}
        try:
            change_by_user(call, data.get("code"), data.get("fields"), data.get("note"), request.user)
        except ChangeError as e:
            raise ValidationError(e.errors) from None
        call = get_object_or_404(
            with_audit_score(calls_of(request).select_related("report", "recording", "agent_version")), room=room)
        events = list(CallEvent.objects.filter(call=call).order_by("seq"))
        return Response(call_detail(call, events))


class NeedsPersonView(_Base):
    def post(self, request, room):
        call = get_object_or_404(calls_of(request), room=room)
        data = request.data if isinstance(request.data, dict) else {}
        if "handled" not in data and "needs_person" in data:
            if data["needs_person"] is not True:
                raise ValidationError({"needs_person": ["Must be true or false."]})
            call.needs_person, call.needs_person_handled_at = True, None  # mark for a call back
        else:
            handled = data.get("handled")
            if not isinstance(handled, bool):
                raise ValidationError({"handled": ["Must be true or false."]})
            call.needs_person_handled_at = timezone.now() if handled else None
        call.save(update_fields=["needs_person", "needs_person_handled_at"])
        return Response({"room": call.room, "needs_person": call.needs_person,
                         "handled_at": call.needs_person_handled_at})


class CallFeedbackView(_Base):
    """GET: everyone's feedback on the call, yours first. PUT: save yours (replaces it). Any member may rate a
    call: rating it changes nothing about the call itself."""

    def get_permissions(self):
        return [IsMember()]

    def get(self, request, room):
        call = get_object_or_404(calls_of(request), room=room)
        rows = sorted(call.feedback.select_related("author"), key=lambda f: f.author_id != request.user.id)
        return Response([call_feedback.as_dict(f, request.user) for f in rows])

    def put(self, request, room):
        call = get_object_or_404(calls_of(request), room=room)
        fields = call_feedback.clean(request.data)
        fb, _ = CallFeedback.objects.update_or_create(call=call, author=request.user, defaults=fields)
        return Response(call_feedback.as_dict(fb, request.user))

    def delete(self, request, room):
        call = get_object_or_404(calls_of(request), room=room)
        CallFeedback.objects.filter(call=call, author=request.user).delete()
        return Response(status=204)


# --- dashboard --------------------------------------------------------------------------------------

class DashboardView(_Base):
    def get(self, request):
        workspace = workspace_for(request)
        raw = request.query_params.get("date")
        day = parse_date(raw, "date") if raw else timezone.localtime(timezone.now(), IST).date()
        start = day_start(day)
        end = day_start(day + timedelta(days=1))
        calls = Call.objects.filter(workspace=workspace)

        today = list(calls.filter(started_at__gte=start, started_at__lt=end).select_related("report"))
        groups = [c.disposition_group for c in today]
        connected = [c for c, g in zip(today, groups) if g != NOT_REACHED]
        durations = [d for c in connected if (d := duration_s(c)) is not None]

        week = (
            calls.filter(started_at__gte=day_start(day - timedelta(days=6)), started_at__lt=end)
            .exclude(disposition_group="").values("disposition_group").annotate(n=Count("id"))
        )
        week_counts = dict.fromkeys(GROUPS, 0)
        for row in week:
            if row["disposition_group"] in week_counts:
                week_counts[row["disposition_group"]] += row["n"]

        needs = (
            calls.filter(needs_person=True, needs_person_handled_at__isnull=True)
            .select_related("report").order_by(F("started_at").desc(nulls_last=True), "-id")[:10]
        )
        live = Agent.objects.filter(workspace=workspace, status=Agent.PUBLISHED).first()
        return Response({
            "calls_today": len(today),
            "connected_pct": round(100 * len(connected) / len(today)) if today else None,
            "interested": sum(1 for g in groups if g == "Interested"),
            "avg_duration_s": round(sum(durations) / len(durations)) if durations else None,
            "needs_person": [
                {"room": c.room, "caller": c.caller, "reason": _text(outcome_data(c).get("reason")),
                 "at": c.started_at}
                for c in needs
            ],
            "outcomes_week": [{"outcome": g, "count": n} for g, n in week_counts.items()],
            "live_agent": {"id": live.id, "name": live.name, "phone_number": live.phone_number} if live else None,
        })


# --- live -------------------------------------------------------------------------------------------

def livekit():
    return async_to_sync(livekit_state.fetch_livekit_state)()


def _sip_participant(room_state):
    for p in room_state.get("participants") or []:
        if isinstance(p, dict) and p.get("kind") == "sip" and p.get("identity"):
            return p
    return None


def _latest_city(events) -> str:
    for e in reversed(events):
        if e.type == CallEvent.FIELD_CAPTURED:
            p = _dict(e.payload)
            if p.get("field") == "city" and isinstance(p.get("value"), str) and p["value"]:
                return p["value"]
    return ""


def _step_path(events) -> list[str]:
    """Step names in the order the call entered them, consecutive repeats collapsed."""
    path: list[str] = []
    for e in events:
        if e.type != CallEvent.STEP_ENTERED:
            continue
        name = _dict(e.payload).get("step_name")
        if isinstance(name, str) and name and (not path or path[-1] != name):
            path.append(name)
    return path


class LiveListView(_Base):
    def get(self, request):
        direction = request.query_params.get("direction", "").strip()
        if direction and direction not in (Call.INBOUND, Call.OUTBOUND):
            raise ValidationError({"direction": ["Choose inbound or outbound."]})
        rooms = [r for r in livekit().get("live") or [] if isinstance(r, dict) and r.get("room")]
        mine = calls_of(request).filter(room__in=[r["room"] for r in rooms])
        if direction:
            mine = mine.filter(direction=direction)
        calls = {c.room: c for c in mine}
        events: dict[int, list] = {c.id: [] for c in calls.values()}
        for e in CallEvent.objects.filter(call_id__in=list(events)).order_by("call_id", "seq"):
            events[e.call_id].append(e)
        out = []
        for r in rooms:
            call = calls.get(r["room"])
            if call is None:
                continue
            evs = events[call.id]
            sip = _sip_participant(r) or {}
            started = call.started_at
            if started is None and isinstance(r.get("created_at"), int) and r["created_at"]:
                started = datetime.fromtimestamp(r["created_at"], tz=IST)
            out.append({
                "room": call.room,
                "direction": call.direction,
                "caller": call.caller or _text(sip.get("phone")),
                "city": _latest_city(evs),
                "started_at": started,
                "step_path": _step_path(evs),
                "captured": captured_fields(evs),
                "current_step": latest(evs, CallEvent.STEP_ENTERED, "step_name"),
                "mood": latest(evs, CallEvent.MOOD, "label"),
                "transcript_tail": transcript(evs)[-LIVE_TAIL:],
            })
        return Response(out)


class _LiveAction(_Base):
    def live_room(self, room):
        """The live room's state if `room` is this workspace's call and is live now; else 404."""
        get_object_or_404(calls_of(self.request), room=room)
        state = livekit()
        if not _dict(state.get("server")).get("ok", True):
            return None, Response({"detail": "Couldn't reach the call server."}, status=502)
        for r in state.get("live") or []:
            if isinstance(r, dict) and r.get("room") == room:
                return r, None
        raise Http404("This call isn't live.")

    def run(self, coro_fn, *args, done):
        try:
            async_to_sync(coro_fn)(*args)
        except Exception:
            logger.exception("LiveKit action failed")
            return Response({"detail": "The call server refused that; try again."}, status=502)
        return Response({"detail": done})


class LiveTransferView(_LiveAction):
    def post(self, request, room):
        get_object_or_404(calls_of(request), room=room)
        if not settings.HANDOFF_SIP_URI:
            return Response({"detail": "Live transfer isn't set up."}, status=409)
        live, error = self.live_room(room)
        if error:
            return error
        caller = _sip_participant(live)
        if caller is None:
            raise Http404("No caller on this call.")
        return self.run(livekit_state.transfer, room, caller["identity"], settings.HANDOFF_SIP_URI,
                        done="Transferred.")


class LiveEndView(_LiveAction):
    def post(self, request, room):
        _, error = self.live_room(room)
        if error:
            return error
        return self.run(livekit_state.end_call, room, done="Call ended.")


# --- phone numbers ----------------------------------------------------------------------------------

class PhoneNumbersView(_Base):
    def get(self, request):
        workspace = workspace_for(request)
        ours = list(
            Agent.objects.filter(workspace=workspace).exclude(status=Agent.ARCHIVED).exclude(phone_number="")
            .order_by(F("status").desc(), "-updated_at")  # "published" sorts before "draft"
            .values_list("name", "phone_number")
        )
        theirs = list(Agent.objects.exclude(workspace=workspace).exclude(phone_number="")
                      .values_list("phone_number", flat=True))
        outbound = list(OutboundTrunk.objects.filter(workspace=workspace))
        matched = set()
        out = []
        for trunk in livekit().get("trunks") or []:
            if not isinstance(trunk, dict):
                continue
            for number in trunk.get("numbers") or []:
                name = next((n for n, phone in ours if same_number(phone, number)), None)
                if name is None and any(same_number(phone, number) for phone in theirs):
                    continue  # another workspace's number
                trunk_out = next((t for t in outbound if same_number(t.phone_number, number)), None)
                if trunk_out is not None:
                    matched.add(trunk_out.id)
                out.append({"number": number, "trunk_name": _text(trunk.get("name")), "agent_name": name,
                            "inbound": True, "outbound": trunk_data(trunk_out) if trunk_out else None})
        # Numbers that only place calls (no inbound trunk).
        for t in outbound:
            if t.id not in matched:
                name = next((n for n, phone in ours if same_number(phone, t.phone_number)), None)
                out.append({"number": t.phone_number, "trunk_name": t.name, "agent_name": name,
                            "inbound": False, "outbound": trunk_data(t)})
        return Response(out)
