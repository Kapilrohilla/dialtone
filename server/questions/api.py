"""Console API of caller questions (KAP-48): the inbox, one question's evidence, answering and the settings."""
import re

from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from audits.build import call_start, lines_from_events, lines_from_report
from calls.models import CallEvent
from calls.serializers import recording_fields
from voiceagents.models import Agent
from workspaces.permissions import CanEdit, CanManageTeam, IsMember, workspace_for

from . import grouping, prefs, resolve
from .models import QuestionAsk, QuestionGroup

TABS = [QuestionGroup.NEEDS_REVIEW, QuestionGroup.COLLECTING, QuestionGroup.ANSWERED, QuestionGroup.REJECTED]
SORTS = {
    "callers": ["-callers", "-asks", "-last_asked_at", "-id"],
    "asks": ["-asks", "-callers", "-last_asked_at", "-id"],
    "recent": ["-last_asked_at", "-id"],
    "oldest": ["first_asked_at", "id"],
}
MAX_ASKS = 50


def _name(user):
    return (user.get_full_name() or user.email or user.username) if user else None


def _int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


class _Base(APIView):
    def get_permissions(self):
        return [CanEdit()] if self.request.method not in ("GET", "HEAD", "OPTIONS") else [IsMember()]

    def group(self, pk) -> QuestionGroup:
        return get_object_or_404(QuestionGroup.objects.select_related("workspace", "resolved_in_version__agent"),
                                 pk=pk, workspace=workspace_for(self.request))


def _agents_of(group_ids) -> dict[int, list[dict]]:
    """{group id: [{"id", "name", "version"}]} of the agents whose calls asked each group."""
    out: dict[int, list[dict]] = {}
    rows = (QuestionAsk.objects.filter(group_id__in=group_ids, agent__isnull=False)
            .values("group_id", "agent_id", "agent__name").annotate(n=Count("id")).order_by("group_id", "-n"))
    for r in rows:
        out.setdefault(r["group_id"], []).append({"id": r["agent_id"], "name": r["agent__name"]})
    return out


def row(g: QuestionGroup, agents: list[dict] | None = None) -> dict:
    return {
        "id": g.id,
        "title": g.title,
        "category": g.category,
        "status": g.status,
        "callers": g.callers,
        "asks": g.asks,
        "gap": g.gap,
        "first_asked_at": g.first_asked_at,
        "last_asked_at": g.last_asked_at,
        "reopened": g.reopened,
        "agents": agents or [],
    }


def detail(g: QuestionGroup) -> dict:
    p = prefs.for_workspace(g.workspace)
    asks = g.ask_set.all()
    versions = (asks.filter(agent_version__isnull=False)
                .values("agent_version__agent__name", "agent_version__number")
                .annotate(n=Count("id")).order_by("-n")[:1])
    v = versions[0] if versions else None
    resolved_in = g.resolved_in_version
    return {
        **row(g, _agents_of([g.id]).get(g.id, [])),
        "total_asks": asks.count(),
        "total_callers": asks.values("caller_hash").distinct().count(),
        "calls": asks.values("call_id").distinct().count(),
        "version": {"agent": v["agent_version__agent__name"], "number": v["agent_version__number"]} if v else None,
        "phrasings": resolve.phrasings(g, 20),
        "threshold": p["threshold"],
        "count": p["count"],
        "draft_answers": p["draft_answers"],
        "draft": {"answer": g.draft_answer, "destination": g.draft_destination, "note": g.draft_note}
        if g.draft_answer else None,
        "resolution": {
            "destination": g.destination, "answer": g.answer, "target": g.target, "notify_again": g.notify_again,
            "resolved_by": _name(g.resolved_by), "resolved_at": g.resolved_at,
            "resolved_in_version": {"agent": resolved_in.agent.name, "number": resolved_in.number}
            if resolved_in else None,
        } if g.status == QuestionGroup.ANSWERED or g.destination else None,
        "rejection": {"reason": g.reject_reason, "rejected_by": _name(g.rejected_by), "rejected_at": g.rejected_at}
        if g.status == QuestionGroup.REJECTED else None,
        "merged_into": g.merged_into_id,
    }


class QuestionListView(_Base):
    def get(self, request):
        ws = workspace_for(request)
        grouping.recount_if_stale(ws)
        status = request.query_params.get("status") or QuestionGroup.NEEDS_REVIEW
        if status not in TABS:
            return Response({"detail": f"status must be one of {', '.join(TABS)}."}, status=400)
        qs = QuestionGroup.objects.filter(workspace=ws)
        counts = dict(qs.filter(status__in=TABS).values_list("status").annotate(n=Count("id")))
        qs = qs.filter(status=status)
        agent = _int(request.query_params.get("agent"))
        if agent:
            qs = qs.filter(ask_set__agent_id=agent).distinct()
        gap = request.query_params.get("gap")
        if gap in prefs.GAP_TYPES:
            qs = qs.filter(gap=gap)
        q = (request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(title__icontains=q) | Q(category__icontains=q) | Q(ask_set__text__icontains=q)).distinct()
        qs = qs.order_by(*SORTS.get(request.query_params.get("sort") or "callers", SORTS["callers"]))
        groups = list(qs[:500])
        agents = _agents_of([g.id for g in groups])
        p = prefs.for_workspace(ws)
        month_start = timezone.localtime().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        return Response({
            "counts": {t: counts.get(t, 0) for t in TABS},
            "settings": p,
            "month": {
                "unanswered_asks": QuestionAsk.objects.filter(workspace=ws, asked_at__gte=month_start).count(),
                "answered": QuestionGroup.objects.filter(workspace=ws, status=QuestionGroup.ANSWERED,
                                                         resolved_at__gte=month_start).count(),
                "answered_live": QuestionGroup.objects.filter(workspace=ws, status=QuestionGroup.ANSWERED,
                                                              resolved_in_version__isnull=False).count(),
            },
            "results": [row(g, agents.get(g.id)) for g in groups],
        })


class QuestionSummaryView(_Base):
    def get(self, request):
        ws = workspace_for(request)
        grouping.recount_if_stale(ws)
        p = prefs.for_workspace(ws)
        n = QuestionGroup.objects.filter(workspace=ws, status=QuestionGroup.NEEDS_REVIEW).count()
        return Response({"needs_review": n, "show_count": p["notify_sidebar"]})


class QuestionDetailView(_Base):
    def get(self, request, pk):
        return Response(detail(self.group(pk)))


def _context(call, ask) -> tuple[list[dict], float | None]:
    """A few transcript lines around the question (the question and the agent's reply highlighted), and where the
    question is in the recording."""
    events = list(CallEvent.objects.filter(call=call, type=CallEvent.TURN).order_by("seq"))
    t0 = call_start(call, events)
    report = call.report if hasattr(call, "report") else None
    lines = lines_from_events(events, t0) or lines_from_report(report, t0)
    i = ask.line if isinstance(ask.line, int) and 0 <= ask.line < len(lines) else None
    if i is None or lines[i].speaker != "caller":
        i = next((ln.i for ln in lines if ln.speaker == "caller" and ask.at_s is not None and ln.at_s is not None
                  and abs(ln.at_s - ask.at_s) < 0.6), None)
    out = []
    if i is not None:
        reply = next((ln.i for ln in lines[i + 1:] if ln.speaker == "agent"), None)
        end = (reply if reply is not None else i) + 1
        for ln in lines[max(0, i - 1):end]:
            out.append({"speaker": ln.speaker, "text": ln.text, "at_s": ln.at_s,
                        "highlight": "question" if ln.i == i else "reply" if ln.i == reply else None})
    return out, t0


class QuestionAsksView(_Base):
    def get(self, request, pk):
        g = self.group(pk)
        asks = list(g.ask_set.select_related("call__report", "call__recording", "agent_version__agent")
                    .order_by("-asked_at", "-id")[:MAX_ASKS])
        out = []
        for a in asks:
            call = a.call
            lines, t0 = _context(call, a)
            rec = recording_fields(call)
            rec_at = None
            if rec["recording_url"] and a.at_s is not None:
                offset = (rec["recording_started_at"] - t0).total_seconds() if rec["recording_started_at"] and t0 \
                    else 0.0
                rec_at = max(0.0, round(a.at_s - offset, 1))
            digits = re.sub(r"\D", "", call.caller or "")
            out.append({
                "id": a.id,
                "room": call.room,
                "caller_ending": digits[-5:] if len(digits) >= 5 else "",
                "started_at": call.started_at,
                "disposition": call.disposition_name or call.disposition_code or "",
                "disposition_group": call.disposition_group,
                "agent": a.agent_version.agent.name if a.agent_version else None,
                "version": a.agent_version.number if a.agent_version else None,
                "text": a.text,
                "agent_reply": a.agent_reply,
                "gap": a.gap,
                "at_s": a.at_s,
                "recording_url": rec["recording_url"],
                "recording_at_s": rec_at,
                "recording_duration_s": rec["recording_duration_s"],
                "lines": lines,
            })
        return Response({"total": g.ask_set.count(), "results": out})


class _Action(_Base):
    def fail(self, e: resolve.ResolveError):
        return Response({"detail": e.detail}, status=e.status)


class ResolveView(_Action):
    def post(self, request, pk):
        g = self.group(pk)
        try:
            result = resolve.resolve(g, request.user, request.data if isinstance(request.data, dict) else {})
        except resolve.ResolveError as e:
            return self.fail(e)
        g.refresh_from_db()
        return Response({**detail(g), **result})


class RejectView(_Action):
    def post(self, request, pk):
        g = self.group(pk)
        try:
            resolve.reject(g, request.user, (request.data or {}).get("reason"))
        except resolve.ResolveError as e:
            return self.fail(e)
        return Response(detail(g))


class ReopenView(_Action):
    def post(self, request, pk):
        g = self.group(pk)
        try:
            resolve.reopen(g)
        except resolve.ResolveError as e:
            return self.fail(e)
        return Response(detail(g))


class MergeView(_Action):
    def post(self, request, pk):
        g = self.group(pk)
        try:
            into = resolve.merge(g, (request.data or {}).get("into"))
        except resolve.ResolveError as e:
            return self.fail(e)
        return Response(detail(into))


class DraftAnswerView(_Action):
    def post(self, request, pk):
        g = self.group(pk)
        try:
            resolve.draft(g)
        except resolve.ResolveError as e:
            return self.fail(e)
        return Response(detail(g))


class QuestionSettingsView(APIView):
    def get_permissions(self):
        return [IsMember(), CanManageTeam()] if self.request.method != "GET" else [IsMember()]

    def get(self, request):
        ws = workspace_for(request)
        p = prefs.for_workspace(ws)
        return Response({"settings": p, "preview": grouping.preview(ws, p), "defaults": prefs.DEFAULTS})

    def patch(self, request):
        ws = workspace_for(request)
        changes, errors = prefs.validate(request.data)
        if errors:
            return Response(errors, status=400)
        stored = dict(ws.question_settings) if isinstance(ws.question_settings, dict) else {}
        stored.update(changes)
        ws.question_settings = stored
        ws.save(update_fields=["question_settings"])
        p = prefs.for_workspace(ws)
        grouping.recount_workspace(ws, p)
        return Response({"settings": p, "preview": grouping.preview(ws, p), "defaults": prefs.DEFAULTS})


class QuestionSettingsPreviewView(APIView):
    """What the inbox would hold with unsaved settings (the Settings page banner)."""

    permission_classes = [IsMember]

    def post(self, request):
        ws = workspace_for(request)
        changes, errors = prefs.validate(request.data)
        if errors:
            return Response(errors, status=400)
        return Response(grouping.preview(ws, {**prefs.for_workspace(ws), **changes}))


class AgentChoicesView(_Base):
    """Agents that asked questions, for the inbox filter."""

    def get(self, request):
        ws = workspace_for(request)
        ids = QuestionAsk.objects.filter(workspace=ws, agent__isnull=False).values_list("agent_id", flat=True)
        agents = Agent.objects.filter(pk__in=ids).order_by("name")
        return Response([{"id": a.id, "name": a.name} for a in agents])
