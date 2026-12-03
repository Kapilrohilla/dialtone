"""Outbound calling, phase 1 (KAP-49): trunks, Call now, the agent's dial reports and call direction."""
import json
from datetime import datetime, timedelta, timezone

import pytest
from django.test import Client, override_settings
from django.utils import timezone as djtz
from livekit import api as lkapi

from calls.models import Call
from calls.numbers import e164
from outbound import api as outbound_api
from outbound import sip
from outbound.models import CallAttempt, OutboundTrunk
from outbound.window import in_calling_hours
from tests.test_report import token
from tests.test_runtime_api import RUNTIME, get_config, published_agent
from tests.test_webhook import feed

pytestmark = pytest.mark.django_db


@pytest.fixture
def lk(monkeypatch):
    """Fake LiveKit: records dispatches, trunk saves, hang-ups; `fail` makes the named call raise."""
    state = {"dispatched": [], "saved": [], "deleted": [], "hung_up": [], "fail": set(), "n": 0}

    async def save_trunk(trunk):
        if "save" in state["fail"]:
            raise RuntimeError("refused")
        state["n"] += 1
        state["saved"].append(trunk.phone_number)
        return trunk.livekit_trunk_id or f"ST_{state['n']}"

    async def delete_trunk(trunk_id):
        state["deleted"].append(trunk_id)

    async def dispatch(room, metadata):
        if "dispatch" in state["fail"]:
            raise RuntimeError("no worker")
        state["dispatched"].append((room, metadata))

    async def hang_up(room):
        state["hung_up"].append(room)

    async def sip_call_status(room):
        return "ringing"

    async def test_call(trunk_id, to):
        return {"ok": False, "sip_status_code": 486, "detail": "Busy Here"}

    for name, fn in [("save_trunk", save_trunk), ("delete_trunk", delete_trunk), ("dispatch", dispatch),
                     ("hang_up", hang_up), ("sip_call_status", sip_call_status), ("test_call", test_call)]:
        monkeypatch.setattr(sip, name, fn)
    monkeypatch.setattr(outbound_api, "in_calling_hours", lambda: True)
    return state


def make_trunk(workspace, number="+918047182200", **kw):
    fields = {"address": "example.pstn.twilio.com", "livekit_trunk_id": "ST_x", "max_channels": 2}
    fields.update(kw)
    return OutboundTrunk.objects.create(workspace=workspace, phone_number=number, **fields)


def report(client, attempt_id, bearer=None, **body):
    return client.post(
        f"/api/runtime/attempts/{attempt_id}", data=json.dumps(body), content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {bearer if bearer is not None else token(RUNTIME)}",
    )


# --- numbers and hours ------------------------------------------------------------------------------

@pytest.mark.parametrize("raw,want", [
    ("98201 45567", "+919820145567"),
    ("+91 98201 45567", "+919820145567"),
    ("919820145567", "+919820145567"),
    ("080 4718 2200", "+918047182200"),
    ("+1 (415) 555-0100", "+14155550100"),
    ("0091 98201 45567", "+919820145567"),
    ("12345", None),
    ("+91 98201", None),
    ("call me", None),
    ("९८२०१४५५६७", None),
    ("", None),
])
def test_e164(raw, want):
    assert e164(raw) == want


@pytest.mark.parametrize("hour,ok", [(8, False), (9, True), (20, True), (21, False), (2, False)])
def test_calling_hours_are_9_to_21_ist(hour, ok):
    ist = datetime(2026, 12, 3, hour, 30, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    assert in_calling_hours(ist) is ok


@override_settings(OUTBOUND_CALLING_START=6, OUTBOUND_CALLING_END=23)
def test_calling_hours_can_only_narrow():
    ist = timezone(timedelta(hours=5, minutes=30))
    assert not in_calling_hours(datetime(2026, 12, 3, 7, tzinfo=ist))
    assert not in_calling_hours(datetime(2026, 12, 3, 22, tzinfo=ist))


# --- trunks -----------------------------------------------------------------------------------------

def test_admin_creates_trunk_in_livekit_and_password_is_never_returned(member, workspace, lk):
    c = member("admin")
    r = c.post("/api/outbound-trunks", {
        "phone_number": "080 4718 2200", "address": "sip:example.pstn.twilio.com", "transport": "tls",
        "auth_username": "dialtone", "auth_password": "s3cret", "max_channels": 10, "number_series": "1600",
    }, format="json")
    assert r.status_code == 201, r.content
    body = r.json()
    assert body["phone_number"] == "+918047182200"
    assert body["address"] == "example.pstn.twilio.com"
    assert body["has_password"] is True and "auth_password" not in body
    assert body["max_channels"] == 10 and body["number_series"] == "1600"
    assert lk["saved"] == ["+918047182200"]
    trunk = OutboundTrunk.objects.get()
    assert trunk.livekit_trunk_id == "ST_1" and trunk.auth_password == "s3cret"

    # A blank password on edit keeps the saved one.
    r = c.patch(f"/api/outbound-trunks/{trunk.id}", {"auth_password": "", "max_channels": 4}, format="json")
    assert r.status_code == 200, r.content
    trunk.refresh_from_db()
    assert trunk.auth_password == "s3cret" and trunk.max_channels == 4


def test_trunk_validation_and_duplicates(member, workspace, lk):
    c = member("admin")
    r = c.post("/api/outbound-trunks", {"phone_number": "nope", "address": "x"}, format="json")
    assert r.status_code == 400 and "phone_number" in r.json()
    r = c.post("/api/outbound-trunks", {"phone_number": "+918047182200", "address": "bad host!"}, format="json")
    assert r.status_code == 400 and "address" in r.json()
    make_trunk(workspace)
    r = c.post("/api/outbound-trunks", {"phone_number": "08047182200", "address": "a.example.com"}, format="json")
    assert r.status_code == 400 and "phone_number" in r.json()


def test_trunk_livekit_failure_saves_nothing(member, workspace, lk):
    lk["fail"].add("save")
    r = member("admin").post("/api/outbound-trunks", {"phone_number": "+918047182200",
                                                       "address": "a.example.com"}, format="json")
    assert r.status_code == 502
    assert not OutboundTrunk.objects.exists()


def test_only_admins_manage_trunks_and_other_workspaces_are_hidden(member, workspace, other_workspace, lk):
    mine = make_trunk(workspace)
    theirs = make_trunk(other_workspace, "+918000000001")
    editor = member("editor")
    assert editor.get("/api/outbound-trunks").status_code == 200
    assert [t["id"] for t in editor.get("/api/outbound-trunks").json()] == [mine.id]
    assert editor.post("/api/outbound-trunks", {}, format="json").status_code == 403
    assert editor.delete(f"/api/outbound-trunks/{mine.id}").status_code == 403
    assert member("admin").get(f"/api/outbound-trunks/{theirs.id}").status_code == 404


def test_delete_trunk_removes_it_from_livekit(member, workspace, lk):
    trunk = make_trunk(workspace)
    assert member("admin").delete(f"/api/outbound-trunks/{trunk.id}").status_code == 204
    assert lk["deleted"] == ["ST_x"] and not OutboundTrunk.objects.exists()


def test_trunk_test_call_stores_the_result(member, workspace, lk):
    trunk = make_trunk(workspace)
    r = member("admin").post(f"/api/outbound-trunks/{trunk.id}/test-call", {"phone": "9820145567"}, format="json")
    assert r.status_code == 200, r.content
    assert r.json()["ok"] is False and r.json()["sip_status_code"] == 486
    trunk.refresh_from_db()
    assert trunk.last_test_ok is False and trunk.last_test_detail == "SIP 486: Busy Here"


def test_phone_numbers_include_outbound(member, workspace, monkeypatch, lk):
    from calls import livekit_state

    async def state():
        return {"server": {"ok": True}, "trunks": [{"name": "inbound-main", "numbers": ["+918047182200"]}]}

    monkeypatch.setattr(livekit_state, "fetch_livekit_state", state)
    make_trunk(workspace, "+918047182200")
    make_trunk(workspace, "+911400000000", number_series="140")
    rows = member("viewer").get("/api/phone-numbers").json()
    assert [(r["number"], r["inbound"], r["outbound"]["phone_number"]) for r in rows] == [
        ("+918047182200", True, "+918047182200"), ("+911400000000", False, "+911400000000")]


# --- Call now ---------------------------------------------------------------------------------------

def place(client, **body):
    return client.post("/api/calls/outbound", {"phone": "+91 98201 45567", **body}, format="json")


def test_call_now_dispatches_the_agent_to_an_out_room(member, workspace, lk):
    agent, version = published_agent(workspace, phone_number="+918047182200")
    trunk = make_trunk(workspace)
    c = member("editor")

    r = place(c, name="Ramesh Kumar", lead={"city": "Pune", "plan": "Monthly"})

    assert r.status_code == 201, r.content
    body = r.json()
    attempt = CallAttempt.objects.get()
    assert body["room"] == f"out-{attempt.id}" and body["status"] == "queued"
    assert attempt.phone == "+919820145567" and attempt.trunk == trunk and attempt.agent_version == version
    [(room, metadata)] = lk["dispatched"]
    assert room == f"out-{attempt.id}"
    assert metadata == {
        "outbound": {"attempt_id": attempt.id, "agent_id": agent.id, "phone": "+919820145567", "trunk_id": "ST_x"},
        "lead": {"city": "Pune", "plan": "Monthly", "name": "Ramesh Kumar"},
    }
    call = Call.objects.get(room=room)
    assert call.direction == Call.OUTBOUND and call.attempt == attempt and call.workspace == workspace
    assert call.caller == "+919820145567" and call.called == "+918047182200"


@pytest.mark.parametrize("setup,code", [
    ("unpublished", "not_published"),
    ("no_trunk", "no_trunk"),
    ("outside_hours", "outside_hours"),
])
def test_call_now_refusals(member, workspace, lk, monkeypatch, setup, code):
    if setup == "unpublished":
        from tests.test_publish import make_agent
        make_agent(workspace)
        make_trunk(workspace)
    else:
        published_agent(workspace)
        if setup != "no_trunk":
            make_trunk(workspace)
    if setup == "outside_hours":
        monkeypatch.setattr(outbound_api, "in_calling_hours", lambda: False)
    r = place(member("editor"))
    assert r.status_code == 409 and r.json()["code"] == code
    assert not lk["dispatched"] and not CallAttempt.objects.exists()


def test_call_now_validates_phone_and_lead(member, workspace, lk):
    published_agent(workspace)
    make_trunk(workspace)
    c = member("editor")
    assert place(c, phone="12").status_code == 400
    assert place(c, lead={"bad key": "x"}).status_code == 400
    assert place(c, lead={"nested": {"a": 1}}).status_code == 400
    assert place(c, lead=["x"]).status_code == 400
    assert member("viewer").post("/api/calls/outbound", {"phone": "9820145567"}, format="json").status_code == 403


def test_call_now_respects_trunk_channels(member, workspace, lk):
    published_agent(workspace)
    make_trunk(workspace, max_channels=1)
    c = member("editor")
    assert place(c).status_code == 201
    r = place(c)
    assert r.status_code == 409 and r.json()["code"] == "trunk_busy"
    # A stuck attempt (never picked up) stops holding its channel.
    CallAttempt.objects.update(created_at=djtz.now() - timedelta(minutes=5))
    assert place(c).status_code == 201
    assert CallAttempt.objects.filter(status="failed").count() == 1


def test_call_now_dispatch_failure_marks_the_attempt_failed(member, workspace, lk):
    published_agent(workspace)
    make_trunk(workspace)
    lk["fail"].add("dispatch")
    r = place(member("editor"))
    assert r.status_code == 502
    assert CallAttempt.objects.get().status == "failed"


def test_attempt_detail_and_hang_up(member, workspace, other_workspace, lk):
    published_agent(workspace)
    make_trunk(workspace)
    c = member("editor")
    attempt_id = place(c).json()["id"]
    CallAttempt.objects.filter(pk=attempt_id).update(status="dialing", dialed_at=djtz.now())

    body = c.get(f"/api/calls/outbound/{attempt_id}").json()
    assert body["status"] == "dialing" and body["progress"] == "ringing"
    assert body["call_room"] == f"out-{attempt_id}"

    r = c.post(f"/api/calls/outbound/{attempt_id}/hang-up")
    assert r.status_code == 200 and r.json()["status"] == "canceled"
    assert lk["hung_up"] == [f"out-{attempt_id}"]
    # A late report from the agent doesn't overwrite the hang-up.
    assert report(Client(), attempt_id, status="answered").json()["changed"] is False
    assert CallAttempt.objects.get(pk=attempt_id).status == "canceled"

    # Another workspace's attempt is not found.
    from django.contrib.auth import get_user_model
    from rest_framework.test import APIClient
    from workspaces.models import Membership
    u = get_user_model().objects.create_user(username="x@o.com", email="x@o.com", password="pw-test-12345")
    Membership.objects.create(user=u, workspace=other_workspace, role="editor")
    other = APIClient()
    other.force_login(u)
    assert other.get(f"/api/calls/outbound/{attempt_id}").status_code == 404


# --- the agent's side -------------------------------------------------------------------------------

def test_runtime_config_serves_the_published_version_for_the_attempt(client, member, workspace, lk):
    agent, version = published_agent(workspace)
    make_trunk(workspace)
    attempt_id = place(member("editor")).json()["id"]

    r = get_config(client, attempt=attempt_id, agent=agent.id, room=f"out-{attempt_id}")
    assert r.status_code == 200, r.content
    assert r.json()["version_id"] == version.id

    # The room, attempt and agent must all match.
    assert get_config(client, attempt=attempt_id, agent=agent.id, room="out-999").status_code == 404
    assert get_config(client, attempt=attempt_id, agent=agent.id + 1, room=f"out-{attempt_id}").status_code == 404
    assert get_config(client, bearer="junk", attempt=attempt_id, agent=agent.id,
                      room=f"out-{attempt_id}").status_code == 401
    # A call hung up (or given up on) before the agent dialled gets no config, so it is never dialled.
    CallAttempt.objects.filter(pk=attempt_id).update(status="canceled")
    assert get_config(client, attempt=attempt_id, agent=agent.id, room=f"out-{attempt_id}").status_code == 404


def test_answered_attempt_with_no_end_heard_stops_holding_its_channel(member, workspace, lk):
    published_agent(workspace)
    make_trunk(workspace, max_channels=1)
    c = member("editor")
    assert place(c).status_code == 201
    CallAttempt.objects.update(status="answered", answered_at=djtz.now() - timedelta(minutes=40))
    assert place(c).status_code == 201
    assert CallAttempt.objects.filter(status="completed").count() == 1


def test_attempt_reports_move_forward_only(client, member, workspace, lk):
    published_agent(workspace)
    make_trunk(workspace)
    attempt_id = place(member("editor")).json()["id"]

    assert report(client, attempt_id, bearer="junk", status="dialing").status_code == 401
    assert report(client, attempt_id, status="ringing").status_code == 400
    assert report(client, attempt_id, status="dialing").json()["changed"] is True
    assert report(client, attempt_id, status="answered").json()["changed"] is True
    attempt = CallAttempt.objects.get()
    call = Call.objects.get(attempt=attempt)
    assert attempt.answered_at is not None and call.answered_at == attempt.answered_at
    # Answered can't become busy, and nothing goes back to dialing.
    assert report(client, attempt_id, status="busy").json()["changed"] is False
    assert report(client, attempt_id, status="dialing").json()["changed"] is False
    assert report(client, 99999, status="dialing").status_code == 404


def test_busy_report_is_final(client, member, workspace, lk):
    published_agent(workspace)
    make_trunk(workspace)
    attempt_id = place(member("editor")).json()["id"]
    report(client, attempt_id, status="dialing")
    r = report(client, attempt_id, status="busy", sip_status_code=486, sip_status="Busy Here")
    assert r.json() == {"status": "busy", "changed": True}
    attempt = CallAttempt.objects.get()
    assert attempt.sip_status_code == 486 and attempt.ended_at is not None
    assert report(client, attempt_id, status="answered").json()["changed"] is False


def test_room_finished_completes_an_answered_attempt(client, member, workspace, lk, monkeypatch):
    published_agent(workspace)
    make_trunk(workspace)
    attempt_id = place(member("editor")).json()["id"]
    report(client, attempt_id, status="answered")
    room = f"out-{attempt_id}"
    joined = lkapi.WebhookEvent(
        event="participant_joined", room=lkapi.Room(name=room), created_at=1_762_300_000,
        participant=lkapi.ParticipantInfo(identity="sip", kind=lkapi.ParticipantInfo.Kind.SIP,
                                          attributes={"sip.phoneNumber": "+919820145567"}),
    )
    finished = lkapi.WebhookEvent(event="room_finished", room=lkapi.Room(name=room), created_at=1_762_300_100)
    feed(monkeypatch, client, joined, finished)
    assert CallAttempt.objects.get().status == "completed"
    call = Call.objects.get(room=room)
    assert call.ended_at is not None
    # The SIP join didn't overwrite the answer time the agent reported.
    assert call.answered_at == CallAttempt.objects.get().answered_at


def test_calls_list_filters_by_direction(member, workspace, lk):
    published_agent(workspace)
    make_trunk(workspace)
    c = member("editor")
    place(c)
    Call.objects.create(room="call-in-1", workspace=workspace, caller="+919111111111", started_at=djtz.now())
    rows = c.get("/api/calls").json()["results"]
    assert {r["direction"] for r in rows} == {"inbound", "outbound"}
    out = c.get("/api/calls", {"direction": "outbound"}).json()["results"]
    assert [r["direction"] for r in out] == ["outbound"]
    assert [r["room"] for r in c.get("/api/calls", {"direction": "inbound"}).json()["results"]] == ["call-in-1"]
    assert c.get("/api/calls", {"direction": "sideways"}).status_code == 400
    detail = c.get(f"/api/calls/{out[0]['room']}").json()
    assert detail["attempt"]["status"] == "queued"
