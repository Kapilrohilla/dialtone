from django.db import transaction
from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from calls.numbers import strip_nul
from workflows.models import Workflow
from workspaces.permissions import CanEdit, IsMember, workspace_for

from . import faq
from .models import FaqEntry, KnowledgeDocument, add_revision as _add_revision
from .serializers import (
    KnowledgeDetailSerializer,
    KnowledgeListSerializer,
    KnowledgeWriteSerializer,
    RevisionDetailSerializer,
    RevisionSerializer,
)

MAX_UPLOAD_BYTES = 1024 * 1024


class _Base(APIView):
    def get_permissions(self):
        return [CanEdit()] if self.request.method not in ("GET", "HEAD", "OPTIONS") else [IsMember()]

    def doc(self, pk, kind=None):
        """A document or FAQ of this workspace that is not deleted; `kind` narrows it to one of them."""
        filters = {"kind": kind} if kind else {}
        return get_object_or_404(
            KnowledgeDocument, pk=pk, workspace=workspace_for(self.request), archived=False, **filters
        )


def _workflow_steps_using(doc) -> list[tuple[str, str]]:
    """(step, workflow) names of knowledge steps that answer from `doc`, in the current revision of each
    workflow still in use. Older revisions and archived workflows don't count."""
    uses = []
    for wf in Workflow.objects.filter(workspace_id=doc.workspace_id, archived=False).order_by("id"):
        cur = wf.current
        steps = cur.graph.get("steps") if cur is not None and isinstance(cur.graph, dict) else None
        for st in steps if isinstance(steps, list) else []:
            if not isinstance(st, dict) or st.get("type") != "knowledge":
                continue
            kid = st.get("knowledge_id")
            if isinstance(kid, int) and not isinstance(kid, bool) and kid == doc.id:
                name = st.get("name") if isinstance(st.get("name"), str) else ""
                uses.append((name.strip() or str(st.get("id", "")), wf.name))
    return uses


class KnowledgeListView(_Base):
    def get(self, request):
        """Documents and FAQs together, newest edit first."""
        from voiceagents.models import Agent

        qs = KnowledgeDocument.objects.filter(workspace=workspace_for(request), archived=False).annotate(
            used_by_count=Count("agents", filter=Q(agents__status__in=["draft", "published"]), distinct=True),
            entry_count=Count("faq_entries", distinct=True),
        ).prefetch_related(Prefetch("agents", queryset=Agent.objects.only("id", "name", "status")))
        return Response(KnowledgeListSerializer(qs, many=True).data)

    def post(self, request):
        """A new document (`kind` "doc", the default, with a title) or an empty FAQ (`kind` "faq"; the title
        defaults to "FAQ", "FAQ 2"…)."""
        s = KnowledgeWriteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        ws = workspace_for(request)
        kind = s.validated_data.get("kind", KnowledgeDocument.DOC)
        title = (s.validated_data.get("title") or "").strip()
        if kind == KnowledgeDocument.FAQ:
            if s.validated_data.get("body_md"):
                return Response({"detail": "Add a FAQ's questions one by one."}, status=400)
            doc = KnowledgeDocument.objects.create(workspace=ws, kind=kind, title=title or faq.default_title(ws))
            return Response(KnowledgeDetailSerializer(doc).data, status=status.HTTP_201_CREATED)
        if not title:
            return Response({"detail": "A title is required."}, status=400)
        with transaction.atomic():
            doc = KnowledgeDocument.objects.create(workspace=ws, title=title)
            _add_revision(doc, s.validated_data.get("body_md", ""), request.user)
        return Response(KnowledgeDetailSerializer(doc).data, status=status.HTTP_201_CREATED)


class KnowledgeDetailView(_Base):
    def get(self, request, pk):
        return Response(KnowledgeDetailSerializer(self.doc(pk)).data)

    def patch(self, request, pk):
        doc = self.doc(pk)
        s = KnowledgeWriteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        if "body_md" in s.validated_data and doc.kind == KnowledgeDocument.FAQ:
            return Response({"detail": "Edit a FAQ's questions one by one."}, status=400)
        with transaction.atomic():
            if "title" in s.validated_data:
                title = s.validated_data["title"].strip()
                if not title:
                    return Response({"detail": "Title cannot be empty."}, status=400)
                doc.title = title
                doc.save(update_fields=["title", "updated_at"])
            if "body_md" in s.validated_data:
                _add_revision(doc, s.validated_data["body_md"], request.user)
        doc.refresh_from_db()
        return Response(KnowledgeDetailSerializer(doc).data)

    def delete(self, request, pk):
        """Remove a document or FAQ from the console and from every agent that links it.

        Published agents keep quoting it until they are published again (their snapshot holds the text).
        A workflow step that answers from it would be left pointing at nothing, so that is refused. The row
        and its revisions stay in the database, archived."""
        doc = self.doc(pk)
        uses = _workflow_steps_using(doc)
        if uses:
            step, workflow = uses[0]
            more = len(uses) - 1
            also = f" and {more} other step{'s' if more > 1 else ''}" if more else ""
            verb = "use" if more else "uses"
            return Response(
                {"detail": f'The "{step}" step of the workflow "{workflow}"{also} {verb} this '
                           f'{"FAQ" if doc.kind == KnowledgeDocument.FAQ else "document"}. '
                           "Pick another one there first."},
                status=status.HTTP_409_CONFLICT,
            )
        with transaction.atomic():
            locked = KnowledgeDocument.objects.select_for_update().get(pk=doc.pk)
            locked.archived = True
            locked.save(update_fields=["archived", "updated_at"])
            locked.agents.clear()
        return Response(status=status.HTTP_204_NO_CONTENT)


class KnowledgeAgentsView(_Base):
    def put(self, request, pk):
        """Set which agents quote this document or FAQ: {"agents": [ids]}. Archived agents keep their links. Like
        a change on the agent's page, callers hear it once that agent is published again."""
        from voiceagents.models import Agent

        doc = self.doc(pk)
        ids = request.data.get("agents") if isinstance(request.data, dict) else None
        if not isinstance(ids, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
            return Response({"detail": "Send the agents as a list of ids."}, status=400)
        ws = workspace_for(request)
        live = Agent.objects.filter(workspace=ws).exclude(status=Agent.ARCHIVED)
        chosen = list(live.filter(id__in=set(ids)))
        if len(chosen) != len(set(ids)):
            return Response({"detail": "Choose agents from this workspace."}, status=400)
        linked = set(live.filter(knowledge=doc).values_list("id", flat=True))
        with transaction.atomic():
            for agent in live.filter(id__in=linked - {a.id for a in chosen}):
                agent.knowledge.remove(doc)
                agent.updated_by = request.user
                agent.save(update_fields=["updated_by", "updated_at"])
            for agent in chosen:
                if agent.id not in linked:
                    agent.knowledge.add(doc)
                    agent.updated_by = request.user
                    agent.save(update_fields=["updated_by", "updated_at"])
        doc = self.doc(pk)
        return Response(KnowledgeDetailSerializer(doc).data)


class KnowledgeUploadView(_Base):
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        f = request.FILES.get("file")
        if f is None:
            return Response({"detail": "Attach a .md file in the 'file' field."}, status=400)
        name = f.name or ""
        if not name.lower().endswith(".md"):
            return Response({"detail": "Only .md (Markdown) files are supported."}, status=400)
        if f.size > MAX_UPLOAD_BYTES:
            return Response({"detail": "File is too large; the limit is 1 MB."}, status=400)
        try:
            body = strip_nul(f.read().decode("utf-8"))  # Postgres text rejects NUL
        except UnicodeDecodeError:
            return Response({"detail": "File must be UTF-8 text."}, status=400)
        title = name[: -len(".md")].strip() or "Untitled"
        with transaction.atomic():
            doc = KnowledgeDocument.objects.create(workspace=workspace_for(request), title=title[:200])
            _add_revision(doc, body, request.user)
        return Response(KnowledgeDetailSerializer(doc).data, status=status.HTTP_201_CREATED)


class RevisionListView(_Base):
    def get(self, request, pk):
        doc = self.doc(pk)
        return Response(RevisionSerializer(doc.revisions.select_related("edited_by"), many=True).data)


class RevisionDetailView(_Base):
    def get(self, request, pk, number):
        doc = self.doc(pk)
        rev = get_object_or_404(doc.revisions.select_related("edited_by"), number=number)
        return Response(RevisionDetailSerializer(rev).data)


# -- FAQs (KAP-48) ------------------------------------------------------------------------------------

def _name(user):
    return (user.get_full_name() or user.email or user.username) if user else None


def faq_entry_payload(e, published_rev) -> dict:
    group = e.source_group
    return {
        "id": e.id,
        "category": e.category,
        "question": e.question,
        "alternates": e.alternates if isinstance(e.alternates, list) else [],
        "answer": e.answer,
        "source_group": {"id": group.id, "callers": group.callers} if group else None,
        "published": published_rev is not None and e.revision <= published_rev,
        "created_by": _name(e.created_by),
        "updated_at": e.updated_at,
    }


def faq_payload(doc) -> dict:
    published_rev = faq.published_revision(doc)
    entries = list(doc.faq_entries.select_related("source_group", "created_by").order_by("category", "id"))
    rows = [faq_entry_payload(e, published_rev) for e in entries]
    cur = doc.current
    return {
        "document_id": doc.id,
        "title": doc.title,
        "revision": cur.number if cur else 0,
        # The published agent links this FAQ, so publishing it brings callers the unpublished entries.
        "has_published_agent": published_rev is not None,
        "unpublished": sum(1 for r in rows if not r["published"]),
        "categories": sorted({e.category for e in entries if e.category}, key=str.lower),
        "entries": rows,
    }


class FaqListView(_Base):
    def get(self, request, pk):
        return Response(faq_payload(self.doc(pk, KnowledgeDocument.FAQ)))

    def post(self, request, pk):
        doc = self.doc(pk, KnowledgeDocument.FAQ)
        try:
            entry = faq.create(doc, request.data if isinstance(request.data, dict) else {}, request.user)
        except faq.Invalid as e:
            return Response({"detail": e.detail}, status=400)
        return Response(faq_entry_payload(entry, faq.published_revision(doc)), status=status.HTTP_201_CREATED)


class FaqDetailView(_Base):
    def entry(self, pk):
        return get_object_or_404(FaqEntry.objects.select_related("document", "source_group"), pk=pk,
                                 document__workspace=workspace_for(self.request),
                                 document__kind=KnowledgeDocument.FAQ, document__archived=False)

    def patch(self, request, pk):
        entry = self.entry(pk)
        try:
            faq.update(entry, request.data if isinstance(request.data, dict) else {}, request.user)
        except faq.Invalid as e:
            return Response({"detail": e.detail}, status=400)
        return Response(faq_entry_payload(entry, faq.published_revision(entry.document)))

    def delete(self, request, pk):
        faq.delete(self.entry(pk), request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class FaqImportView(_Base):
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request, pk):
        doc = self.doc(pk, KnowledgeDocument.FAQ)
        f = request.FILES.get("file")
        if f is None:
            return Response({"detail": "Attach a .csv file in the 'file' field."}, status=400)
        if f.size > MAX_UPLOAD_BYTES:
            return Response({"detail": "File is too large; the limit is 1 MB."}, status=400)
        try:
            text = strip_nul(f.read().decode("utf-8-sig"))
        except UnicodeDecodeError:
            return Response({"detail": "File must be UTF-8 text."}, status=400)
        try:
            added = faq.import_csv(doc, text, request.user)
        except faq.Invalid as e:
            return Response({"detail": e.detail}, status=400)
        return Response({"added": added, **faq_payload(doc)}, status=status.HTTP_201_CREATED)
