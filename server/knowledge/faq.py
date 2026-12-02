"""FAQs (KAP-48): entries edited one by one, rendered into the FAQ document's revisions.

Agents read knowledge as Markdown from their published snapshot, so a FAQ is written there as one document like any
other. A workspace may have several FAQs; each reaches the agents linked to it, exactly like a document.
"""
import csv
import io

from django.db import transaction

from .models import FAQ_TITLE, FaqEntry, KnowledgeDocument, add_revision

MAX_QUESTION = 300
MAX_ANSWER = 4000
MAX_CATEGORY = 80
MAX_ALTERNATES = 10
MAX_IMPORT_ROWS = 500
GENERAL = "General"


class Invalid(Exception):
    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


def clean_alternates(value, question: str = "") -> list[str]:
    out: list[str] = []
    seen = {question.strip().lower()} if question else set()
    for v in value if isinstance(value, list) else []:
        if not isinstance(v, str):
            continue
        v = " ".join(v.split())[:MAX_QUESTION]
        if v and v.lower() not in seen:
            seen.add(v.lower())
            out.append(v)
    return out[:MAX_ALTERNATES]


def clean(data: dict, partial: bool = False) -> dict:
    """Validated entry fields from request data. Raises Invalid with a user-facing message."""
    out = {}
    if "question" in data or not partial:
        q = data.get("question")
        q = " ".join(q.split()) if isinstance(q, str) else ""
        if not q:
            raise Invalid("A question is required.")
        if len(q) > MAX_QUESTION:
            raise Invalid(f"Keep the question under {MAX_QUESTION} characters.")
        out["question"] = q
    if "answer" in data or not partial:
        a = data.get("answer")
        a = a.strip() if isinstance(a, str) else ""
        if not a:
            raise Invalid("An answer is required.")
        if len(a) > MAX_ANSWER:
            raise Invalid(f"Keep the answer under {MAX_ANSWER} characters.")
        out["answer"] = a
    if "category" in data:
        c = data.get("category")
        out["category"] = (" ".join(c.split()) if isinstance(c, str) else "")[:MAX_CATEGORY]
    if "alternates" in data:
        out["alternates"] = clean_alternates(data.get("alternates"), out.get("question", ""))
    return out


def render(entries) -> str:
    """The FAQ as Markdown, grouped by category (uncategorised entries under "General")."""
    groups: dict[str, list[FaqEntry]] = {}
    for e in entries:
        groups.setdefault(e.category.strip() or GENERAL, []).append(e)
    parts = []
    for category in sorted(groups, key=lambda c: (c == GENERAL, c.lower())):
        lines = [f"### {category}"]
        for e in groups[category]:
            lines.append("")
            lines.append(f"**Q: {e.question}**")
            if e.alternates:
                lines.append("Also asked as: " + "; ".join(e.alternates))
            lines.append(f"A: {e.answer}")
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def rewrite(doc: KnowledgeDocument, user, touched: list[FaqEntry] = ()) -> int:
    """Write the FAQ's current entries as a new revision (inside the caller's transaction) and stamp the touched
    entries with it. Returns the revision number."""
    entries = list(FaqEntry.objects.filter(document=doc).order_by("category", "id"))
    rev = add_revision(doc, render(entries), user)
    ids = [e.pk for e in touched if e.pk]
    if ids:
        FaqEntry.objects.filter(pk__in=ids).update(revision=rev.number)
        for e in touched:
            e.revision = rev.number
    return rev.number


def create(doc: KnowledgeDocument, data: dict, user, source_group=None) -> FaqEntry:
    fields = clean(data)
    with transaction.atomic():
        entry = FaqEntry.objects.create(document=doc, created_by=user, updated_by=user, source_group=source_group,
                                        **fields)
        rewrite(doc, user, [entry])
    return entry


def update(entry: FaqEntry, data: dict, user) -> FaqEntry:
    fields = clean(data, partial=True)
    if "alternates" in fields and "question" not in fields:
        fields["alternates"] = clean_alternates(fields["alternates"], entry.question)
    with transaction.atomic():
        for k, v in fields.items():
            setattr(entry, k, v)
        entry.updated_by = user
        entry.save()
        rewrite(entry.document, user, [entry])
    return entry


def delete(entry: FaqEntry, user) -> None:
    with transaction.atomic():
        doc = entry.document
        entry.delete()
        rewrite(doc, user)


def import_csv(doc: KnowledgeDocument, text: str, user) -> int:
    """Add entries from CSV text with a header row: question, answer, category (optional), alternates (optional,
    separated by "|"). All rows or none. Returns how many were added."""
    reader = csv.DictReader(io.StringIO(text))
    header = {(h or "").strip().lower(): h for h in reader.fieldnames or []}
    if "question" not in header or "answer" not in header:
        raise Invalid('The first row must name the columns, with at least "question" and "answer".')
    rows = []
    for n, row in enumerate(reader, start=2):
        if n - 1 > MAX_IMPORT_ROWS:
            raise Invalid(f"Import at most {MAX_IMPORT_ROWS} questions at a time.")
        get = lambda k: (row.get(header[k]) or "") if k in header else ""  # noqa: E731
        if not get("question").strip() and not get("answer").strip():
            continue
        data = {"question": get("question"), "answer": get("answer"), "category": get("category"),
                "alternates": [a for a in get("alternates").split("|")]}
        try:
            rows.append(clean(data))
        except Invalid as e:
            raise Invalid(f"Row {n}: {e.detail}") from None
    if not rows:
        raise Invalid("The file has no questions.")
    with transaction.atomic():
        made = [FaqEntry.objects.create(document=doc, created_by=user, updated_by=user, **r) for r in rows]
        rewrite(doc, user, made)
    return len(made)


def default_title(workspace) -> str:
    """"FAQ", or "FAQ 2", "FAQ 3"… when the workspace already has a FAQ by that name."""
    taken = set(KnowledgeDocument.objects.filter(workspace=workspace, kind=KnowledgeDocument.FAQ, archived=False)
                .values_list("title", flat=True))
    n = 1
    while (title := FAQ_TITLE if n == 1 else f"{FAQ_TITLE} {n}") in taken:
        n += 1
    return title


def published_revision(doc: KnowledgeDocument) -> int | None:
    """The revision of this FAQ the workspace's published agent quotes: 0 when it quotes none of it, None when no
    published agent links this FAQ (callers then hear none of it whatever is published)."""
    from voiceagents.models import Agent

    agent = (Agent.objects.filter(workspace_id=doc.workspace_id, status=Agent.PUBLISHED)
             .select_related("published_version").first())
    if agent is None or agent.published_version is None or not agent.knowledge.filter(pk=doc.pk).exists():
        return None
    for k in (agent.published_version.snapshot or {}).get("knowledge") or []:
        if isinstance(k, dict) and k.get("id") == doc.id:
            return k.get("revision") or 0
    return 0
