from django.conf import settings
from django.db import models
from django.db.models import Q

FAQ_TITLE = "FAQ"


class KnowledgeDocument(models.Model):
    """A knowledge document. ``kind == "faq"`` is the workspace FAQ (KAP-48): one per workspace, never archived, edited
    as entries (``FaqEntry``) whose rendered text is written to its revisions, and always included on publish."""

    DOC, FAQ = "doc", "faq"
    KINDS = [(DOC, "Document"), (FAQ, "FAQ")]

    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="knowledge_documents")
    kind = models.CharField(max_length=4, choices=KINDS, default=DOC)
    title = models.CharField(max_length=200)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    archived = models.BooleanField(default=False)

    class Meta:
        ordering = ["-updated_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["workspace"], condition=Q(kind="faq"), name="one_faq_per_workspace"),
        ]

    @classmethod
    def faq_for(cls, workspace) -> "KnowledgeDocument":
        """The workspace FAQ, created on first use."""
        doc, _ = cls.objects.get_or_create(workspace=workspace, kind=cls.FAQ, defaults={"title": FAQ_TITLE})
        return doc

    @property
    def current(self):
        return self.revisions.order_by("-number").first()

    def __str__(self):
        return self.title


class KnowledgeRevision(models.Model):
    document = models.ForeignKey(KnowledgeDocument, on_delete=models.CASCADE, related_name="revisions")
    number = models.PositiveIntegerField()
    body_md = models.TextField(blank=True, default="")
    edited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-number"]
        constraints = [models.UniqueConstraint(fields=["document", "number"], name="uniq_knowledge_revision")]


class FaqEntry(models.Model):
    """One question and answer of the workspace FAQ. Each save re-renders the FAQ into a new ``KnowledgeRevision``;
    ``revision`` is the FAQ revision that save wrote, so an entry is unpublished while the published agent quotes
    an older one."""

    document = models.ForeignKey(KnowledgeDocument, on_delete=models.CASCADE, related_name="faq_entries")
    category = models.CharField(max_length=80, blank=True, default="")
    question = models.CharField(max_length=300)
    alternates = models.JSONField(default=list, blank=True)  # other ways callers ask it
    answer = models.TextField()
    # The caller-question group this entry answered (KAP-48); null when a person added it by hand.
    source_group = models.ForeignKey(
        "questions.QuestionGroup", null=True, blank=True, on_delete=models.SET_NULL, related_name="faq_entries"
    )
    revision = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["category", "id"]

    def __str__(self):
        return self.question


def add_revision(doc, body, user):
    """Append a revision unless `body` equals the current one; the current revision either way. Caller holds a
    transaction.

    The document row is locked first so concurrent saves number their revisions one after the other."""
    KnowledgeDocument.objects.select_for_update().only("pk").get(pk=doc.pk)
    cur = doc.revisions.order_by("-number").first()
    if cur is not None and cur.body_md == body:
        return cur
    rev = KnowledgeRevision.objects.create(
        document=doc, number=(cur.number + 1) if cur else 1, body_md=body, edited_by=user
    )
    doc.save(update_fields=["updated_at"])
    return rev
