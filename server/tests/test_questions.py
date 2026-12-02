"""Caller questions and the FAQ (KAP-48), with Gemini mocked: FAQ CRUD and publish, extraction, grouping and the
threshold, settings, the inbox API, resolving and rejecting."""
import copy
from datetime import timedelta

import pytest
from django.utils import timezone

from calls.models import Call, CallEvent, CallReport
from knowledge.models import FaqEntry, KnowledgeDocument
from questions import ai, grouping, run
from questions.models import QuestionAsk, QuestionGroup, QuestionScan
from tests.test_publish import make_agent, make_user
from voiceagents.models import AgentVersion
from voiceagents.publish import is_outdated, publish

pytestmark = pytest.mark.django_db

LINES = [
    ("agent", "Welcome to Northwind Car Rentals. How can I help you?"),
    ("caller", "Can I pay the security deposit in cash at pickup?"),
    ("agent", "We require a credit card on file for all rental reservations."),
    ("caller", "OK, and is fuel included?"),
    ("agent", "Yes, the tank is full at pickup."),
]
OUT = {"questions": [
    {"line": 1, "question": "Can I pay the security deposit in cash at pickup?",
     "question_en": "Can I pay the security deposit in cash?", "category": "Pricing and payment",
     "agent_reply": "We require a credit card on file.", "verdict": "not_covered"},
    {"line": 3, "question": "is fuel included?", "question_en": "Is fuel included in the rental price?",
     "category": "Pricing", "agent_reply": "Yes", "verdict": "answered"},
    {"line": 2, "question": "an agent line", "question_en": "Invented", "category": "", "agent_reply": "",
     "verdict": "guessed"},
]}
# Unit vectors: the deposit question in any language maps near DEPOSIT.
DEPOSIT = ai.normalize([1.0, 0.0, 0.0])
NEAR = ai.normalize([1.0, 0.25, 0.0])  # cos ~0.97
OTHER = ai.normalize([0.0, 1.0, 0.0])


@pytest.fixture
def gemini(monkeypatch, settings):
    settings.GOOGLE_API_KEY = "test-key"

    class Calls(list):
        out = OUT
        vectors: dict = {}

    calls = Calls()

    def fake_generate(system, prompt, schema, model, timeout_s=60.0):
        calls.append(prompt)
        return copy.deepcopy(calls.out), {"input": 10, "output": 5}

    def fake_embed(texts):
        return [calls.vectors.get(t, DEPOSIT if "deposit" in t.lower() else OTHER) for t in texts]

    monkeypatch.setattr(ai, "generate", fake_generate)
    monkeypatch.setattr(ai, "embed", fake_embed)
    monkeypatch.setattr(run, "start", run.run)
    return calls


def make_version(workspace, agent=None):
    agent = agent or make_agent(workspace)
    return AgentVersion.objects.create(agent=agent, number=agent.versions.count() + 1, snapshot={
        "name": agent.name, "script": [{"title": "Opening", "body_rendered": "Be polite."}], "knowledge": []})


def make_call(workspace, room, caller="+919876543210", version=None, lines=LINES, started=None, seconds=120):
    started = started or timezone.now() - timedelta(hours=1)
    call = Call.objects.create(room=room, workspace=workspace, started_at=started, answered_at=started,
                               ended_at=started + timedelta(seconds=seconds), caller=caller, agent_version=version)
    for i, (speaker, text) in enumerate(lines):
        CallEvent.objects.create(call=call, seq=i + 1, type="turn", payload={"speaker": speaker, "text": text},
                                 at=started + timedelta(seconds=5 * i + 1))
    CallReport.objects.create(call=call, data={"room": room})
    return call


def scan(call):
    s = run.create(call)
    run.run(s.pk)
    s.refresh_from_db()
    return s


# --- FAQ --------------------------------------------------------------------------------------------

def _faq(c, title=None):
    return c.post("/api/knowledge", {"kind": "faq", **({"title": title} if title else {})}, format="json").json()["id"]


def test_faq_crud_writes_revisions(workspace, member):
    c = member("editor")
    pk = _faq(c)
    r = c.get(f"/api/knowledge/{pk}/faq")
    assert r.status_code == 200 and r.json()["entries"] == [] and r.json()["revision"] == 0
    assert r.json()["title"] == "FAQ"
    r = c.post(f"/api/knowledge/{pk}/faq", {"question": "Can I pay in cash?", "answer": "Yes, at the counter.",
                                           "category": "Payment", "alternates": ["Cash chalega?", "can i pay in cash?"]},
               format="json")
    assert r.status_code == 201, r.json()
    entry = r.json()
    assert entry["alternates"] == ["Cash chalega?"] and entry["published"] is False
    doc = KnowledgeDocument.objects.get(pk=pk)
    assert "**Q: Can I pay in cash?**" in doc.current.body_md and doc.current.number == 1
    r = c.patch(f"/api/knowledge/faq/{entry['id']}", {"answer": "Yes, cash or UPI."}, format="json")
    assert r.status_code == 200 and doc.current.number == 2 and "UPI" in doc.current.body_md
    assert c.post(f"/api/knowledge/{pk}/faq", {"question": "", "answer": "x"}, format="json").status_code == 400
    assert c.delete(f"/api/knowledge/faq/{entry['id']}").status_code == 204
    assert doc.current.body_md == "" and not FaqEntry.objects.exists()


def test_faqs_keep_their_own_entries(workspace, member):
    c = member("editor")
    billing, delivery = _faq(c, "Billing FAQ"), _faq(c, "Delivery FAQ")
    c.post(f"/api/knowledge/{billing}/faq", {"question": "Refund?", "answer": "In 5 days."}, format="json")
    c.post(f"/api/knowledge/{delivery}/faq", {"question": "When?", "answer": "Tomorrow."}, format="json")
    assert [e["question"] for e in c.get(f"/api/knowledge/{billing}/faq").json()["entries"]] == ["Refund?"]
    assert [e["question"] for e in c.get(f"/api/knowledge/{delivery}/faq").json()["entries"]] == ["When?"]
    assert "When?" not in KnowledgeDocument.objects.get(pk=billing).current.body_md
    # A deleted FAQ's entries can't be edited any more.
    entry = FaqEntry.objects.get(question="When?")
    c.delete(f"/api/knowledge/{delivery}")
    assert c.patch(f"/api/knowledge/faq/{entry.id}", {"answer": "x"}, format="json").status_code == 404


def test_viewer_cannot_edit_faq(workspace, member):
    pk = _faq(member("editor"))
    assert member("viewer").post(f"/api/knowledge/{pk}/faq", {"question": "q", "answer": "a"},
                                 format="json").status_code == 403


def test_faq_csv_import(workspace, member):
    from django.core.files.uploadedfile import SimpleUploadedFile

    c = member("editor")
    pk = _faq(c)
    f = SimpleUploadedFile("faq.csv", b"question,answer,category,alternates\nQ1?,A1,Cat,a|b\nQ2?,A2,,\n")
    r = c.post(f"/api/knowledge/{pk}/faq/import", {"file": f}, format="multipart")
    assert r.status_code == 201 and r.json()["added"] == 2
    assert FaqEntry.objects.get(question="Q1?").alternates == ["a", "b"]
    bad = SimpleUploadedFile("faq.csv", b"question,answer\nQ3?,\n")
    assert c.post(f"/api/knowledge/{pk}/faq/import", {"file": bad}, format="multipart").status_code == 400
    assert FaqEntry.objects.count() == 2


def test_publish_includes_only_linked_faqs(workspace, member):
    user = make_user()
    agent = make_agent(workspace)
    c = member("editor")
    linked, other = _faq(c, "Billing FAQ"), _faq(c, "Delivery FAQ")
    c.post(f"/api/knowledge/{other}/faq", {"question": "When?", "answer": "Tomorrow."}, format="json")
    publish(agent, user)
    body = c.get(f"/api/knowledge/{linked}/faq").json()
    assert not body["has_published_agent"]  # the published agent doesn't use it
    c.put(f"/api/knowledge/{linked}/agents", {"agents": [agent.id]}, format="json")
    entry = c.post(f"/api/knowledge/{linked}/faq", {"question": "Cash?", "answer": "Yes."}, format="json").json()
    agent.refresh_from_db()
    assert is_outdated(agent)
    body = c.get(f"/api/knowledge/{linked}/faq").json()
    assert body["unpublished"] == 1 and body["has_published_agent"]
    v2 = publish(agent, user)
    assert [k["title"] for k in v2.snapshot["knowledge"]] == ["Billing FAQ"]
    assert "Cash?" in v2.snapshot["knowledge"][0]["body_md"]
    body = c.get(f"/api/knowledge/{linked}/faq").json()
    assert body["unpublished"] == 0 and body["entries"][0]["published"] and entry["id"]


# --- extraction and grouping ------------------------------------------------------------------------

def test_scan_keeps_unanswered_questions_on_caller_lines(workspace, gemini):
    call = make_call(workspace, "r1", version=make_version(workspace))
    s = scan(call)
    assert s.status == QuestionScan.DONE and s.found == 2
    ask = QuestionAsk.objects.get()
    assert ask.gap == "not_covered" and ask.line == 1 and ask.at_s == 6.0
    assert ask.caller_hash and "9876543210" not in ask.caller_hash
    assert ask.group.title == "Can I pay the security deposit in cash?" and ask.group.status == "collecting"
    assert "Can I pay the security deposit" in gemini[0] and "Be polite." in gemini[0]


def test_three_callers_reach_needs_review(workspace, gemini):
    v = make_version(workspace)
    for i in range(2):
        scan(make_call(workspace, f"r{i}", caller=f"+9198765432{i}0", version=v))
    g = QuestionGroup.objects.get()
    assert (g.callers, g.asks, g.status) == (2, 2, "collecting")
    # The same caller again counts as an ask, not a caller.
    scan(make_call(workspace, "again", caller="+919876543200", version=v))
    g.refresh_from_db()
    assert (g.callers, g.asks, g.status) == (2, 3, "collecting")
    # A Hinglish phrasing with a nearby embedding joins the same group.
    gemini.out = {"questions": [{**OUT["questions"][0], "question": "Card nahi hai, cash chalega deposit ke liye?",
                                 "question_en": "Deposit in cash OK?"}]}
    gemini.vectors = {"Deposit in cash OK?": NEAR}
    scan(make_call(workspace, "r3", caller="+919999900000", version=v))
    g.refresh_from_db()
    assert (g.callers, g.asks, g.status) == (3, 4, "needs_review")
    assert QuestionGroup.objects.count() == 1


def test_short_calls_and_old_asks_dont_count(workspace, gemini):
    v = make_version(workspace)
    scan(make_call(workspace, "short", caller="+911111111111", version=v, seconds=10))
    scan(make_call(workspace, "old", caller="+912222222222", version=v,
                   started=timezone.now() - timedelta(days=40)))
    scan(make_call(workspace, "ok", caller="+913333333333", version=v))
    g = QuestionGroup.objects.get()
    assert (g.callers, g.asks) == (1, 1)


def test_rescan_never_duplicates(workspace, gemini):
    call = make_call(workspace, "r1")
    scan(call)
    assert run.create(call) is None
    assert QuestionAsk.objects.count() == 1


def test_report_queues_a_scan(workspace, gemini, django_capture_on_commit_callbacks):
    call = make_call(workspace, "r1")
    with django_capture_on_commit_callbacks(execute=True):
        CallReport.store({"room": call.room})
    assert QuestionScan.objects.get(call=call).status == QuestionScan.DONE


def test_no_key_queues_nothing(workspace, settings, django_capture_on_commit_callbacks):
    settings.GOOGLE_API_KEY = ""
    call = make_call(workspace, "r1")
    with django_capture_on_commit_callbacks(execute=True):
        CallReport.store({"room": call.room})
    assert not QuestionScan.objects.exists()


def test_embedding_failure_falls_back_to_text(workspace, gemini, monkeypatch):
    def boom(texts):
        raise RuntimeError("down")

    monkeypatch.setattr(ai, "embed", boom)
    scan(make_call(workspace, "a", caller="+911111111111"))
    scan(make_call(workspace, "b", caller="+912222222222"))
    assert QuestionGroup.objects.count() == 1 and QuestionGroup.objects.get().callers == 2


# --- settings, inbox, review ------------------------------------------------------------------------

def three_callers(workspace):
    v = make_version(workspace)
    for i in range(3):
        scan(make_call(workspace, f"r{i}", caller=f"+9198765432{i}0", version=v))
    return QuestionGroup.objects.get()


def test_threshold_change_updates_the_inbox(workspace, gemini, member):
    g = three_callers(workspace)
    assert g.status == "needs_review"
    admin = member("admin")
    r = admin.get("/api/questions?status=needs_review")
    assert r.status_code == 200 and [x["id"] for x in r.json()["results"]] == [g.id]
    assert r.json()["counts"]["needs_review"] == 1
    assert admin.post("/api/workspace/question-settings/preview", {"threshold": 4}, format="json").json()[
        "needs_review"] == 0
    r = admin.patch("/api/workspace/question-settings", {"threshold": 4}, format="json")
    assert r.status_code == 200 and r.json()["settings"]["threshold"] == 4
    g.refresh_from_db()
    assert g.status == "collecting"
    assert admin.get("/api/questions?status=collecting").json()["results"][0]["id"] == g.id
    r = admin.patch("/api/workspace/question-settings", {"count": "asks", "threshold": 3}, format="json")
    g.refresh_from_db()
    assert g.status == "needs_review"
    assert admin.patch("/api/workspace/question-settings", {"threshold": 0}, format="json").status_code == 400
    assert member("editor").patch("/api/workspace/question-settings", {"threshold": 2},
                                  format="json").status_code == 403


def test_detail_and_asks_show_evidence(workspace, gemini, member):
    g = three_callers(workspace)
    c = member("viewer")
    d = c.get(f"/api/questions/{g.id}").json()
    assert d["callers"] == 3 and d["phrasings"][0]["count"] == 3 and d["version"]["number"] == 1
    asks = c.get(f"/api/questions/{g.id}/asks").json()
    assert asks["total"] == 3
    first = asks["results"][0]
    assert first["caller_ending"] and first["at_s"] == 6.0
    highlights = [ln["highlight"] for ln in first["lines"]]
    assert highlights == [None, "question", "reply"]
    assert c.get("/api/questions/summary").json() == {"needs_review": 1, "show_count": True}


def test_resolve_to_faq_and_publish(workspace, gemini, member):
    g = three_callers(workspace)
    agent = make_agent(workspace, name="Front desk")
    publish(agent, make_user())
    c = member("editor")
    r = c.post(f"/api/questions/{g.id}/resolve", {"destination": "faq", "answer": "Yes, cash or UPI at pickup.",
                                                 "category": "Payment", "publish": True}, format="json")
    assert r.status_code == 200, r.json()
    body = r.json()
    assert body["status"] == "answered" and body["published_version"]["number"] == 2 and not body["publish_errors"]
    entry = FaqEntry.objects.get()
    assert entry.source_group_id == g.id and entry.category == "Payment"
    # The workspace had no FAQ: the first one is made and every agent quotes it.
    assert entry.document.title == "FAQ" and agent.knowledge.filter(pk=entry.document_id).exists()
    assert entry.alternates == ["Can I pay the security deposit in cash at pickup?"]
    g.refresh_from_db()
    assert g.resolved_in_version.number == 2
    assert c.get("/api/questions?status=answered").json()["results"][0]["id"] == g.id


def test_resolve_picks_one_of_several_faqs(workspace, gemini, member):
    g = three_callers(workspace)
    agent = make_agent(workspace, name="Front desk")
    publish(agent, make_user())
    c = member("editor")
    billing, delivery = _faq(c, "Billing FAQ"), _faq(c, "Delivery FAQ")
    url = f"/api/questions/{g.id}/resolve"
    r = c.post(url, {"destination": "faq", "answer": "Yes."}, format="json")
    assert r.status_code == 400 and r.json()["detail"] == "Pick a FAQ."
    r = c.post(url, {"destination": "faq", "answer": "Yes.", "target": {"faq_id": billing}, "publish": True},
               format="json")
    assert r.status_code == 200, r.json()
    assert FaqEntry.objects.get().document_id == billing
    assert r.json()["resolution"]["target"]["faq_id"] == billing
    assert "does not use the FAQ" in r.json()["publish_errors"][0] and not r.json()["published_version"]
    assert delivery


def test_answered_group_reopens_when_asked_on_the_new_version(workspace, gemini, member):
    g = three_callers(workspace)
    agent = make_agent(workspace, name="Front desk")
    publish(agent, make_user())
    member("editor").post(f"/api/questions/{g.id}/resolve", {"destination": "faq", "answer": "Yes.",
                                                            "publish": True}, format="json")
    g.refresh_from_db()
    v = g.resolved_in_version
    for i in range(3):
        scan(make_call(workspace, f"n{i}", caller=f"+9188888888{i}0", version=v, started=timezone.now()))
    g.refresh_from_db()
    assert g.status == "needs_review" and g.reopened


def test_reject_keeps_absorbing_without_resurfacing(workspace, gemini, member):
    g = three_callers(workspace)
    c = member("editor")
    assert c.post(f"/api/questions/{g.id}/reject", {"reason": ""}, format="json").status_code == 400
    r = c.post(f"/api/questions/{g.id}/reject", {"reason": "Not something we answer on calls."}, format="json")
    assert r.status_code == 200 and r.json()["status"] == "rejected"
    scan(make_call(workspace, "late", caller="+917777777777", version=make_version(workspace)))
    g.refresh_from_db()
    assert g.status == "rejected" and g.callers == 4 and QuestionGroup.objects.count() == 1
    assert c.post(f"/api/questions/{g.id}/reopen").json()["status"] == "needs_review"


def test_resolve_to_document_script_and_workflow(workspace, gemini, member):
    from tests.test_publish import make_doc, make_workflow

    c = member("editor")
    g = three_callers(workspace)
    doc = make_doc(workspace, "Pricing", "Prices.")
    r = c.post(f"/api/questions/{g.id}/resolve", {"destination": "document", "answer": "Cash is fine.",
                                                 "target": {"document_id": doc.id}}, format="json")
    assert r.status_code == 200 and "Cash is fine." in doc.current.body_md and doc.current.number == 2
    agent = make_agent(workspace, name="Desk")
    c.post(f"/api/questions/{g.id}/reopen")
    r = c.post(f"/api/questions/{g.id}/resolve", {"destination": "script", "answer": "Cash is fine.",
                                                 "target": {"agent_id": agent.id}}, format="json")
    agent.refresh_from_db()
    assert r.status_code == 200 and agent.script[-1]["title"] == "Caller questions"
    wf = make_workflow(workspace)
    step_id = wf.current.graph["steps"][0]["id"]
    c.post(f"/api/questions/{g.id}/reopen")
    r = c.post(f"/api/questions/{g.id}/resolve", {"destination": "workflow", "answer": "Cash is fine.",
                                                 "target": {"workflow_id": wf.id, "step_id": step_id}},
               format="json")
    assert r.status_code == 200 and "Cash is fine." in wf.current.graph["steps"][0]["prompt"]
    assert c.post(f"/api/questions/{g.id}/resolve", {"destination": "nowhere", "answer": "x"},
                  format="json").status_code == 400


def test_merge_moves_asks(workspace, gemini, member):
    g = three_callers(workspace)
    gemini.out = {"questions": [{**OUT["questions"][0], "question_en": "Other question"}]}
    gemini.vectors = {"Other question": ai.normalize([0.0, 0.0, 1.0])}
    scan(make_call(workspace, "x", caller="+916666666666"))
    other = QuestionGroup.objects.exclude(pk=g.pk).get()
    r = member("editor").post(f"/api/questions/{other.id}/merge", {"into": g.id}, format="json")
    assert r.status_code == 200 and r.json()["callers"] == 4
    other.refresh_from_db()
    assert other.status == "merged" and other.merged_into_id == g.id


def test_draft_answer(workspace, gemini, member):
    g = three_callers(workspace)
    gemini.out = {"answer": "You can pay [amount] in cash.", "destination": "faq", "note": "Not in the script."}
    r = member("editor").post(f"/api/questions/{g.id}/draft-answer")
    assert r.status_code == 200 and r.json()["draft"]["answer"].startswith("You can pay")


def test_other_workspace_cannot_see_questions(workspace, other_workspace, gemini, member):
    g = three_callers(workspace)
    from django.contrib.auth import get_user_model
    from rest_framework.test import APIClient

    from workspaces.models import Membership

    u = get_user_model().objects.create_user(username="o@x.com", email="o@x.com", password="pw-test-12345")
    Membership.objects.create(user=u, workspace=other_workspace, role="owner")
    c = APIClient()
    c.force_login(u)
    assert c.get(f"/api/questions/{g.id}").status_code == 404
    assert c.get("/api/questions").json()["results"] == []


def test_backfill_command(workspace, gemini):
    from io import StringIO

    from django.core.management import call_command

    make_call(workspace, "b1")
    out = StringIO()
    call_command("scan_caller_questions", stdout=out)
    assert "scanned 1 call" in out.getvalue() and QuestionScan.objects.count() == 1
    grouping.recount_workspace(workspace)


def test_retention_blanks_caller_words(workspace, gemini):
    from io import StringIO

    from django.core.management import call_command

    scan(make_call(workspace, "old", started=timezone.now() - timedelta(days=100)))
    call_command("purge_old_call_data", stdout=StringIO())
    ask = QuestionAsk.objects.get()
    assert ask.text == "" and ask.agent_reply == "" and ask.text_en
