"""Answering, rejecting, merging and drafting caller-question groups (KAP-48).

Answering writes to the draft side only (the FAQ, a document, an agent's script or a workflow step); callers hear it
once an agent is published, which the person may ask for in the same step. ``resolved_in_version`` is the first
agent version published after the answer (set here or by ``record_published`` on a later publish), so an answered
question reopens only when callers keep asking on a version that has the answer.
"""
import json
import uuid

from django.conf import settings
from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from aimodels.catalog import QUESTIONS
from aimodels.resolve import model_for
from audits.build import workflow_of
from knowledge import faq
from knowledge.models import KnowledgeDocument, add_revision
from voiceagents.models import Agent
from workflows.models import Workflow, WorkflowRevision

from . import ai, grouping
from .extract import setup_of
from .models import QuestionAsk, QuestionGroup

SCRIPT_SECTION_TITLE = "Caller questions"
MAX_ANSWER = 4000
MAX_PHRASINGS = 8


class ResolveError(Exception):
    def __init__(self, detail: str, status: int = 400):
        super().__init__(detail)
        self.detail, self.status = detail, status


def phrasings(group: QuestionGroup, limit: int | None = None) -> list[dict]:
    """How callers asked it: [{"text", "count"}], most asked first."""
    # Blank once purge_old_call_data removed the caller's words.
    rows = group.ask_set.exclude(text="").values("text").annotate(n=Count("id")).order_by("-n", "text")
    rows = rows[:limit] if limit else rows
    return [{"text": r["text"], "count": r["n"]} for r in rows]


def _qa(question: str, answer: str) -> str:
    return f"**Q: {question}**\nA: {answer}"


def _published_agent(ws):
    return Agent.objects.filter(workspace=ws, status=Agent.PUBLISHED).first()


def _faq(ws, target) -> KnowledgeDocument:
    """The FAQ named by target["faq_id"]. Without one: the workspace's only FAQ, or a new "FAQ" when it has none."""
    faqs = KnowledgeDocument.objects.filter(workspace=ws, kind=KnowledgeDocument.FAQ, archived=False)
    if target.get("faq_id") is not None:
        doc = faqs.filter(pk=target.get("faq_id")).first() if isinstance(target.get("faq_id"), int) else None
        if doc is None:
            raise ResolveError("Pick a FAQ.")
        return doc
    found = list(faqs[:2])
    if len(found) > 1:
        raise ResolveError("Pick a FAQ.")
    if found:
        return found[0]
    # The first FAQ: every agent quotes it, as the single workspace FAQ did before FAQs could be many.
    doc = KnowledgeDocument.objects.create(workspace=ws, kind=KnowledgeDocument.FAQ, title=faq.default_title(ws))
    for agent in Agent.objects.filter(workspace=ws).exclude(status=Agent.ARCHIVED):
        agent.knowledge.add(doc)
    return doc


def _to_document(ws, target, question, answer, user) -> dict:
    doc = KnowledgeDocument.objects.filter(pk=target.get("document_id"), workspace=ws, kind=KnowledgeDocument.DOC,
                                           archived=False).first()
    if doc is None:
        raise ResolveError("Pick a knowledge document.")
    cur = doc.current
    body = (cur.body_md.rstrip() + "\n\n" if cur and cur.body_md.strip() else "") + _qa(question, answer)
    add_revision(doc, body, user)
    return {"document_id": doc.id, "title": doc.title}


def _to_script(ws, target, question, answer, user) -> tuple[dict, Agent]:
    agent = Agent.objects.select_for_update().filter(pk=target.get("agent_id"), workspace=ws).exclude(
        status=Agent.ARCHIVED).first()
    if agent is None:
        raise ResolveError("Pick an agent.")
    script = [dict(s) for s in agent.script if isinstance(s, dict)] if isinstance(agent.script, list) else []
    section = next((s for s in script if s.get("title") == SCRIPT_SECTION_TITLE), None)
    line = f'If the caller asks "{question}", answer: {answer}'
    if section is None:
        script.append({"id": f"cq-{uuid.uuid4().hex[:8]}", "title": SCRIPT_SECTION_TITLE, "body": line})
    else:
        section["body"] = (str(section.get("body") or "").rstrip() + "\n\n" + line).lstrip()
    agent.script = script
    agent.updated_by = user
    agent.save(update_fields=["script", "updated_by", "updated_at"])
    return {"agent_id": agent.id, "name": agent.name}, agent


def _to_workflow(ws, target, question, answer, user) -> dict:
    wf = Workflow.objects.select_for_update().filter(pk=target.get("workflow_id"), workspace=ws,
                                                     archived=False).first()
    if wf is None:
        raise ResolveError("Pick a workflow.")
    last = wf.revisions.order_by("-number").first()
    graph = json.loads(json.dumps(last.graph)) if last and isinstance(last.graph, dict) else {"steps": [], "paths": []}
    step = next((s for s in graph.get("steps") or [] if isinstance(s, dict) and s.get("id") == target.get("step_id")),
                None)
    if step is None:
        raise ResolveError("Pick a step of the workflow.")
    prompt = str(step.get("prompt") or "").rstrip()
    step["prompt"] = (prompt + "\n\n" if prompt else "") + f'If the caller asks "{question}", answer: {answer}'
    WorkflowRevision.objects.create(workflow=wf, number=(last.number + 1) if last else 1, graph=graph, saved_by=user)
    wf.save(update_fields=["updated_at"])
    return {"workflow_id": wf.id, "step_id": step["id"], "name": wf.name,
            "step_name": str(step.get("name") or step["id"])}


def resolve(group: QuestionGroup, user, data: dict) -> dict:
    """Answer the group into its destination; returns {"published_version", "publish_errors"}."""
    from voiceagents.publish import PublishError, publish

    dest = data.get("destination")
    if dest not in dict(QuestionGroup.DESTINATIONS):
        raise ResolveError("Pick where the answer goes.")
    answer = data.get("answer").strip() if isinstance(data.get("answer"), str) else ""
    if not answer:
        raise ResolveError("Write the answer.")
    if len(answer) > MAX_ANSWER:
        raise ResolveError(f"Keep the answer under {MAX_ANSWER} characters.")
    question = " ".join(data["question"].split()) if isinstance(data.get("question"), str) else ""
    question = question or group.title
    category = data.get("category") if isinstance(data.get("category"), str) else group.category
    target = data.get("target") if isinstance(data.get("target"), dict) else {}
    ws = group.workspace
    to_publish = None
    with transaction.atomic():
        group = QuestionGroup.objects.select_for_update().get(pk=group.pk)
        if group.status == QuestionGroup.MERGED:
            raise ResolveError("This question was merged into another one.", status=409)
        if dest == QuestionGroup.FAQ:
            doc = _faq(ws, target)
            alternates = [p["text"] for p in phrasings(group, MAX_PHRASINGS)]
            try:
                entry = faq.create(doc, {"question": question, "answer": answer, "category": category,
                                         "alternates": alternates}, user, source_group=group)
            except faq.Invalid as e:
                raise ResolveError(e.detail) from None
            stored = {"faq_entry_id": entry.id, "faq_id": doc.id, "name": doc.title}
        elif dest == QuestionGroup.DOCUMENT:
            stored = _to_document(ws, target, question, answer, user)
        elif dest == QuestionGroup.SCRIPT:
            stored, to_publish = _to_script(ws, target, question, answer, user)
        else:
            stored = _to_workflow(ws, target, question, answer, user)
        group.status, group.destination, group.answer, group.target = QuestionGroup.ANSWERED, dest, answer, stored
        group.title = question[:300]
        group.category = (category or "")[:80]
        group.notify_again = data.get("notify_again") is not False
        group.resolved_by, group.resolved_at = user, timezone.now()
        group.resolved_in_version, group.reopened = None, False
        group.reject_reason = ""
        group.save()
    result = {"published_version": None, "publish_errors": []}
    if data.get("publish") is True:
        agent = to_publish or _published_agent(ws)
        if agent is None:
            result["publish_errors"] = ["No agent is published yet, so nothing was published."]
        elif dest == QuestionGroup.FAQ and not agent.knowledge.filter(pk=stored["faq_id"]).exists():
            result["publish_errors"] = [f'{agent.name} does not use the FAQ "{stored["name"]}", so callers will not '
                                        "hear this answer. Link the FAQ to the agent, then publish it."]
        else:
            try:
                version = publish(agent, user)  # record_published sets resolved_in_version
                result["published_version"] = {"agent_id": agent.id, "agent": agent.name, "number": version.number}
            except PublishError as e:
                result["publish_errors"] = e.errors
    return result


def record_published(agent, version) -> int:
    """After a publish: answered groups of the workspace waiting for a version get this one."""
    return QuestionGroup.objects.filter(
        workspace_id=agent.workspace_id, status=QuestionGroup.ANSWERED, resolved_in_version__isnull=True,
        resolved_at__lte=version.published_at,
    ).update(resolved_in_version=version)


def reject(group: QuestionGroup, user, reason: str) -> QuestionGroup:
    reason = reason.strip() if isinstance(reason, str) else ""
    if not reason:
        raise ResolveError("Say why it is rejected.")
    if group.status == QuestionGroup.MERGED:
        raise ResolveError("This question was merged into another one.", status=409)
    group.status, group.reject_reason = QuestionGroup.REJECTED, reason[:1000]
    group.rejected_by, group.rejected_at, group.reopened = user, timezone.now(), False
    group.save()
    return group


def reopen(group: QuestionGroup) -> QuestionGroup:
    """Back to collecting (a rejected or answered question); recounting may move it straight to needs review."""
    if group.status not in (QuestionGroup.ANSWERED, QuestionGroup.REJECTED):
        raise ResolveError("Only answered or rejected questions can be reopened.", status=409)
    group.status, group.reopened = QuestionGroup.COLLECTING, False
    group.save(update_fields=["status", "reopened", "updated_at"])
    return grouping.recount(group)


def merge(group: QuestionGroup, into_id) -> QuestionGroup:
    """Move every ask of `group` into another group of the workspace; `group` is hidden from then on."""
    if not isinstance(into_id, int) or isinstance(into_id, bool) or into_id == group.id:
        raise ResolveError("Pick another question to merge into.")
    with transaction.atomic():
        into = QuestionGroup.objects.select_for_update().filter(pk=into_id, workspace_id=group.workspace_id).exclude(
            status=QuestionGroup.MERGED).first()
        if into is None:
            raise ResolveError("Pick another question to merge into.")
        group = QuestionGroup.objects.select_for_update().get(pk=group.pk)
        if group.status == QuestionGroup.MERGED:
            raise ResolveError("This question was already merged.", status=409)
        QuestionAsk.objects.filter(group=group).update(group=into)
        if group.embedding and into.embedding and len(group.embedding) == len(into.embedding):
            n, m = into.embed_n, group.embed_n
            into.embedding = ai.normalize([(a * n + b * m) / max(1, n + m)
                                           for a, b in zip(into.embedding, group.embedding)])
            into.embed_n = n + m
            into.save(update_fields=["embedding", "embed_n", "updated_at"])
        group.status, group.merged_into = QuestionGroup.MERGED, into
        group.save(update_fields=["status", "merged_into", "updated_at"])
        grouping.recount(group)
        return grouping.recount(into)


# -- draft answers ---------------------------------------------------------------------------------

DRAFT_SYSTEM = """You help a team running an AI phone agent in India answer a question callers keep asking that the
agent couldn't answer. You get the question, how callers phrased it, what the agent replied, and what the agent was
set up with (script, knowledge, workflow).

Return:
- "answer": a short answer (1 to 3 sentences, English) the agent could say, written as a FAQ answer. Use only facts
  from the setup or the agent's replies; where a fact (an amount, a time, a rule) is missing, write a clear
  placeholder in square brackets such as [amount] so a person fills it in. Never invent facts.
- "destination": where the answer fits best: "faq" for a stand-alone fact, "document" when it belongs in one of the
  knowledge documents listed, "script" for how the agent should behave, "workflow" when a workflow step should ask
  or say it.
- "note": one sentence on why the agent couldn't answer (for example "Not in the script or knowledge; the agent
  offered a callback 3 times.")."""

DRAFT_SCHEMA = {
    "type": "object",
    "properties": {
        "answer": {"type": "string"},
        "destination": {"type": "string", "enum": [d for d, _ in QuestionGroup.DESTINATIONS]},
        "note": {"type": "string"},
    },
    "required": ["answer", "destination", "note"],
}


def draft(group: QuestionGroup) -> QuestionGroup:
    """Ask Gemini for an answer to review; stored on the group. Raises ResolveError when it can't."""
    if not settings.GOOGLE_API_KEY:
        raise ResolveError("Drafting isn't set up yet. Ask an admin to add a Google API key.", status=503)
    ws = group.workspace
    asks = list(group.ask_set.select_related("agent_version").order_by("-asked_at")[:10])
    version = next((a.agent_version for a in asks if a.agent_version), None)
    agent = _published_agent(ws)
    if agent is not None and agent.published_version:
        version = agent.published_version
    setup, _ = workflow_of(version)
    docs = list(KnowledgeDocument.objects.filter(workspace=ws, kind=KnowledgeDocument.DOC, archived=False)
                .values_list("title", flat=True)[:20])
    data = {
        "question": group.title,
        "phrasings": phrasings(group, MAX_PHRASINGS),
        "agent_replies": [{"gap": a.gap, "reply": a.agent_reply} for a in asks],
        "agent_setup": setup_of(setup, version),
        "knowledge_documents": docs,
    }
    prompt = "Draft an answer.\n\n" + json.dumps(data, ensure_ascii=False, indent=1)
    try:
        out, _ = ai.generate(DRAFT_SYSTEM, prompt, DRAFT_SCHEMA, model_for(ws, QUESTIONS), 45.0)
    except Exception:  # noqa: BLE001 - user-safe message; the details go to the logs
        import logging

        logging.getLogger(__name__).exception("questions: draft for group %s failed", group.id)
        raise ResolveError("Couldn't draft an answer. Try again.", status=502) from None
    answer = out.get("answer").strip() if isinstance(out.get("answer"), str) else ""
    if not answer:
        raise ResolveError("Couldn't draft an answer. Try again.", status=502)
    dest = out.get("destination") if out.get("destination") in dict(QuestionGroup.DESTINATIONS) else QuestionGroup.FAQ
    group.draft_answer = answer[:MAX_ANSWER]
    group.draft_destination = dest
    group.draft_note = out.get("note").strip()[:500] if isinstance(out.get("note"), str) else ""
    group.save(update_fields=["draft_answer", "draft_destination", "draft_note", "updated_at"])
    return group
