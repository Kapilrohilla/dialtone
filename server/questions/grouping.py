"""Matching each new ask to a group of the same question, and counting groups against the workspace threshold.

A question joins the open, answered or rejected group whose embedding is closest, when it is at least the
strictness cut-off; without embeddings (no key, Gemini down) it joins a group only on the same plain-English text.
Rejected groups keep absorbing asks so the question never resurfaces; answered ones reopen when callers keep asking
on the version that has the answer.
"""
import re
from collections import Counter
from datetime import timedelta

from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from workspaces.models import Workspace

from . import ai, prefs
from .models import QuestionAsk, QuestionGroup

RECOUNT_EVERY_S = 600  # groups age out of the window without new asks; lists recount at most this often


def norm(text: str) -> str:
    return re.sub(r"[^\w]+", " ", (text or "").lower()).strip()


def _blend(centroid: list[float], n: int, v: list[float]) -> list[float]:
    if not centroid or len(centroid) != len(v):
        return list(v)
    return ai.normalize([(c * n + x) / (n + 1) for c, x in zip(centroid, v)])


def best_group(ws, ask: QuestionAsk, cutoff: float, groups=None) -> QuestionGroup | None:
    groups = groups if groups is not None else list(
        QuestionGroup.objects.filter(workspace=ws).exclude(status=QuestionGroup.MERGED))
    if ask.embedding:
        scored = [(ai.cosine(ask.embedding, g.embedding), g) for g in groups if g.embedding]
        scored = [(s, g) for s, g in scored if s >= cutoff]
        if scored:
            return max(scored, key=lambda sg: (sg[0], -sg[1].id))[1]
    key = norm(ask.text_en)
    for g in groups:
        if norm(g.title) == key:
            return g
    return None


def assign(asks: list[QuestionAsk]) -> set[int]:
    """Put new asks (saved, all of one workspace) into groups; the ids of the groups touched. The workspace row is
    locked meanwhile so two calls never start two groups for the same question."""
    if not asks:
        return set()
    touched: set[int] = set()
    with transaction.atomic():
        ws = Workspace.objects.select_for_update().get(pk=asks[0].workspace_id)
        cutoff = prefs.CUTOFFS[prefs.for_workspace(ws)["strictness"]]
        groups = list(QuestionGroup.objects.select_for_update().filter(workspace=ws)
                      .exclude(status=QuestionGroup.MERGED))
        for ask in asks:
            g = best_group(ws, ask, cutoff, groups)
            if g is None:
                g = QuestionGroup.objects.create(
                    workspace=ws, title=ask.text_en, category=ask.category, embedding=ask.embedding,
                    embed_n=1 if ask.embedding else 0, first_asked_at=ask.asked_at, last_asked_at=ask.asked_at,
                )
                groups.append(g)
            elif ask.embedding:
                g.embedding = _blend(g.embedding, g.embed_n, ask.embedding)
                g.embed_n += 1
                g.save(update_fields=["embedding", "embed_n", "updated_at"])
            if not g.category and ask.category:
                g.category = ask.category
                g.save(update_fields=["category", "updated_at"])
            ask.group = g
            ask.save(update_fields=["group"])
            touched.add(g.id)
        for g in QuestionGroup.objects.filter(pk__in=touched):
            recount(g, ws)
    return touched


def counted(group: QuestionGroup, p: dict, now=None):
    """The group's asks that count: a gap type picked in Settings, inside the window, not from a short call."""
    now = now or timezone.now()
    qs = group.ask_set.filter(gap__in=p["gaps"], asked_at__gte=now - timedelta(days=p["window_days"]))
    if p["min_call_s"]:
        qs = qs.filter(Q(call_duration_s__isnull=True) | Q(call_duration_s__gte=p["min_call_s"]))
    return qs


def metric(qs, p: dict) -> tuple[int, int]:
    """(callers, asks) of a queryset of asks; the count Settings picked is compared with the threshold."""
    return qs.values("caller_hash").distinct().count(), qs.count()


def reached(callers: int, asks: int, p: dict) -> bool:
    return (callers if p["count"] == prefs.CALLERS else asks) >= p["threshold"]


def recount(group: QuestionGroup, ws=None, p: dict | None = None, now=None) -> QuestionGroup:
    """Recount a group in its workspace's current settings and move it between collecting and needs review (or
    reopen an answered one). Rejected and merged groups only get their counts updated."""
    ws = ws or group.workspace
    p = p or prefs.for_workspace(ws)
    now = now or timezone.now()
    qs = counted(group, p, now)
    callers, asks = metric(qs, p)
    gaps = Counter(qs.values_list("gap", flat=True))
    every = group.ask_set.all()
    group.callers, group.asks = callers, asks
    group.gap = gaps.most_common(1)[0][0] if gaps else (group.gap or "")
    group.first_asked_at = every.order_by("asked_at").values_list("asked_at", flat=True).first()
    group.last_asked_at = every.order_by("-asked_at").values_list("asked_at", flat=True).first()
    if group.status in QuestionGroup.OPEN:
        group.status = QuestionGroup.NEEDS_REVIEW if reached(callers, asks, p) else QuestionGroup.COLLECTING
    elif group.status == QuestionGroup.ANSWERED and group.notify_again and group.resolved_in_version_id:
        since = group.resolved_in_version.published_at
        after = qs.filter(asked_at__gte=since)
        if reached(*metric(after, p), p):
            group.status, group.reopened = QuestionGroup.NEEDS_REVIEW, True
    group.save(update_fields=["callers", "asks", "gap", "first_asked_at", "last_asked_at", "status", "reopened",
                              "updated_at"])
    return group


def recount_workspace(ws, p: dict | None = None) -> int:
    """Recount every group of the workspace (after a settings change); how many there were."""
    p = p or prefs.for_workspace(ws)
    now = timezone.now()
    groups = list(QuestionGroup.objects.filter(workspace=ws).exclude(status=QuestionGroup.MERGED)
                  .select_related("resolved_in_version"))
    for g in groups:
        recount(g, ws, p, now)
    cache.set(_key(ws), True, RECOUNT_EVERY_S)
    return len(groups)


def _key(ws) -> str:
    return f"questions:recounted:{ws.pk}"


def recount_if_stale(ws) -> None:
    """Recount at most every RECOUNT_EVERY_S, so groups whose asks left the window drop back to collecting."""
    if not cache.get(_key(ws)):
        recount_workspace(ws)


def preview(ws, p: dict) -> dict:
    """What the inbox would hold with settings `p`, without saving anything: {"needs_review", "calls"}."""
    from .models import QuestionScan

    now = timezone.now()
    n = 0
    for g in QuestionGroup.objects.filter(workspace=ws, status__in=QuestionGroup.OPEN):
        if reached(*metric(counted(g, p, now), p), p):
            n += 1
    calls = QuestionScan.objects.filter(workspace=ws, status=QuestionScan.DONE,
                                        call__started_at__gte=now - timedelta(days=p["window_days"])).count()
    return {"needs_review": n, "calls": calls}
