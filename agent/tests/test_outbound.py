"""Outbound calls (KAP-49): dispatch metadata, dialling, attempt reports, config by agent id, the opening line."""

import json

import jwt as pyjwt
import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

import agent
import console_config
from console_config import load_outbound_config
from outbound import DialResult, OutboundCall, dial, outbound_call, report_attempt, status_for
from prompt import outbound_opening_instructions, outbound_opening_line

KEY, SECRET = "devkey", "s" * 40
META = {"outbound": {"attempt_id": 7, "agent_id": 3, "phone": "+919820145567", "trunk_id": "ST_abc"},
        "lead": {"name": "Ramesh Kumar", "city": "Pune"}}


@pytest.fixture(autouse=True)
def cache_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("CONFIG_CACHE_DIR", str(tmp_path))
    console_config._memo.clear()
    return tmp_path


async def serve(routes):
    app = web.Application()
    for method, path, handler in routes:
        app.router.add_route(method, path, handler)
    server = TestServer(app)
    await server.start_server()
    return server, str(server.make_url("")).rstrip("/")


# --- metadata ---------------------------------------------------------------------------------------

def test_outbound_call_from_metadata():
    assert outbound_call(META) == OutboundCall(7, 3, "+919820145567", "ST_abc")
    assert outbound_call(META).identity == "callee-7"


@pytest.mark.parametrize("meta", [
    {},
    {"lead_id": "L1"},
    {"outbound": "yes"},
    {"outbound": {**META["outbound"], "attempt_id": "7"}},
    {"outbound": {**META["outbound"], "agent_id": True}},
    {"outbound": {**META["outbound"], "phone": ""}},
    {"outbound": {**META["outbound"], "trunk_id": None}},
    [],
])
def test_outbound_call_rejects_anything_else(meta):
    assert outbound_call(meta) is None


def test_lead_record_of_an_outbound_call_is_only_the_lead():
    assert agent.lead_record(json.dumps(META)) == {"name": "Ramesh Kumar", "city": "Pune"}
    assert agent.lead_record(json.dumps({"outbound": META["outbound"]})) == {}
    assert agent.lead_record(json.dumps({"outbound": META["outbound"], "lead": "x"})) == {}
    # Inbound dispatch metadata is still the lead itself.
    assert agent.lead_record(json.dumps({"lead_id": "L1"})) == {"lead_id": "L1"}


# --- dialling ---------------------------------------------------------------------------------------

@pytest.mark.parametrize("code,status", [
    (486, "busy"), (600, "busy"), (603, "busy"), (408, "no_answer"), (480, "no_answer"), (487, "no_answer"),
    (503, "failed"), (404, "failed"), (None, "failed"),
])
def test_status_for_sip_codes(code, status):
    assert status_for(code) == status


class FakeSip:
    def __init__(self, error=None):
        self.error = error
        self.requests = []

    async def create_sip_participant(self, request, *, timeout=None):
        self.requests.append((request, timeout))
        if self.error:
            raise self.error


class SipFailure(Exception):
    def __init__(self, code, text):
        super().__init__(text)
        self.message = text
        self.metadata = {"sip_status_code": code, "sip_status": text}


async def test_dial_waits_until_answered_through_the_trunk():
    fake = FakeSip()
    result = await dial(fake, "out-7", OutboundCall(7, 3, "+919820145567", "ST_abc"), ring_timeout_s=20)
    assert result == DialResult("answered", 200, "OK")
    [(req, timeout)] = fake.requests
    assert req.room_name == "out-7" and req.sip_trunk_id == "ST_abc" and req.sip_call_to == "+919820145567"
    assert req.participant_identity == "callee-7" and req.wait_until_answered
    assert req.ringing_timeout.seconds == 20 and timeout == 35


@pytest.mark.parametrize("code,status", [("486", "busy"), ("480", "no_answer"), ("503", "failed")])
async def test_dial_reports_sip_failures(code, status):
    result = await dial(FakeSip(SipFailure(code, "Nope")), "out-7", OutboundCall(7, 3, "+91", "ST"))
    assert result == DialResult(status, int(code), "Nope")


async def test_dial_with_an_error_without_sip_status_is_failed():
    result = await dial(FakeSip(RuntimeError("twirp down")), "out-7", OutboundCall(7, 3, "+91", "ST"))
    assert result.status == "failed" and result.sip_status_code is None and result.sip_status == "twirp down"


# --- reporting --------------------------------------------------------------------------------------

async def test_report_attempt_posts_status_with_runtime_token():
    seen = {}

    async def handler(request):
        seen["path"] = request.path
        seen["body"] = await request.json()
        seen["token"] = request.headers["Authorization"].removeprefix("Bearer ")
        return web.json_response({"status": "busy", "changed": True})

    server, base = await serve([("POST", "/api/runtime/attempts/{id}", handler)])
    try:
        ok = await report_attempt(base, 7, "busy", api_key=KEY, api_secret=SECRET, sip_status_code=486,
                                  sip_status="Busy Here")
    finally:
        await server.close()
    assert ok == {"status": "busy", "changed": True}
    assert seen["path"] == "/api/runtime/attempts/7"
    assert seen["body"] == {"status": "busy", "sip_status_code": 486, "sip_status": "Busy Here", "error": ""}
    claims = pyjwt.decode(seen["token"], SECRET, algorithms=["HS256"], options={"verify_aud": False})
    assert claims["sub"] == "agent-runtime"


async def test_report_attempt_never_raises():
    assert await report_attempt("http://127.0.0.1:1", 7, "dialing", api_key=KEY, api_secret=SECRET,
                                retry_delay_s=0) is None
    assert await report_attempt("", 7, "dialing", api_key=KEY, api_secret=SECRET) is None


async def test_report_attempt_retries_server_errors():
    calls = []

    async def flaky(request):
        calls.append(1)
        if len(calls) < 2:
            return web.json_response({}, status=503)
        return web.json_response({"status": "dialing", "changed": True})

    server, base = await serve([("POST", "/api/runtime/attempts/{id}", flaky)])
    try:
        answer = await report_attempt(base, 7, "dialing", api_key=KEY, api_secret=SECRET, retry_delay_s=0)
    finally:
        await server.close()
    assert answer == {"status": "dialing", "changed": True} and len(calls) == 2


class FakeCtx:
    def __init__(self, sip):
        self.api = type("Api", (), {"sip": sip})()
        self.room = type("Room", (), {"name": "out-7"})()
        self.shutdowns = []

    def shutdown(self, reason=""):
        self.shutdowns.append(reason)


async def run_place_call(monkeypatch, answers, sip):
    """place_call with a console config and the given replies to each attempt report."""
    reports = []

    async def fake_config(*a, **kw):
        return console_config.Config("console", {"settings": {}}, 1)

    async def fake_report(base_url, attempt_id, status, **kw):
        reports.append(status)
        return answers.get(status)

    monkeypatch.setattr(agent, "load_outbound_config", fake_config)
    monkeypatch.setattr(agent, "report_attempt", fake_report)
    ctx = FakeCtx(sip)
    cfg = await agent.place_call(ctx, OutboundCall(7, 3, "+919820145567", "ST"))
    return cfg, reports, ctx


async def test_place_call_dials_only_once_the_console_confirms(monkeypatch):
    sip = FakeSip()
    cfg, reports, ctx = await run_place_call(monkeypatch, {"dialing": {"status": "canceled", "changed": False}}, sip)
    assert cfg is None and reports == ["dialing"] and not sip.requests and ctx.shutdowns

    sip = FakeSip()
    cfg, reports, ctx = await run_place_call(monkeypatch, {}, sip)  # console unreachable
    assert cfg is None and not sip.requests


async def test_place_call_reports_the_dial_result(monkeypatch):
    ok = {"dialing": {"changed": True}}
    cfg, reports, ctx = await run_place_call(monkeypatch, ok, FakeSip())
    assert cfg is not None and cfg.source == "console" and reports == ["dialing", "answered"] and not ctx.shutdowns

    cfg, reports, ctx = await run_place_call(monkeypatch, ok, FakeSip(SipFailure("486", "Busy Here")))
    assert cfg is None and reports == ["dialing", "busy"] and ctx.shutdowns


# --- config -----------------------------------------------------------------------------------------

SNAP = {"agent_id": 3, "version": 2}


async def test_outbound_config_is_fetched_by_attempt_and_agent_and_cached(cache_dir):
    seen = []

    async def ok(request):
        seen.append(dict(request.query))
        return web.json_response({"version_id": 12, "snapshot": SNAP})

    server, base = await serve([("GET", "/api/runtime/config", ok)])
    try:
        cfg = await load_outbound_config(7, 3, "out-7", base_url=base, api_key=KEY, api_secret=SECRET)
        again = await load_outbound_config(8, 3, "out-8", base_url=base, api_key=KEY, api_secret=SECRET)
    finally:
        await server.close()
    assert cfg.source == "console" and cfg.snapshot == SNAP and cfg.version_id == 12
    assert again.source == "console"
    # Not memoised: every call asks the console, which links the call to its version.
    assert seen == [{"attempt": "7", "agent": "3", "room": "out-7"}, {"attempt": "8", "agent": "3", "room": "out-8"}]
    assert (cache_dir / "agent-3.json").exists()

    # Console down: the agent's cached version.
    cached = await load_outbound_config(9, 3, "out-9", base_url="http://127.0.0.1:1", api_key=KEY, api_secret=SECRET)
    assert cached.source == "cache" and cached.snapshot == SNAP


async def test_outbound_config_without_a_published_agent_is_builtin(cache_dir):
    async def missing(request):
        return web.json_response({"detail": console_config.NO_OUTBOUND_AGENT_DETAIL}, status=404)

    server, base = await serve([("GET", "/api/runtime/config", missing)])
    try:
        cfg = await load_outbound_config(7, 3, "out-7", base_url=base, api_key=KEY, api_secret=SECRET)
    finally:
        await server.close()
    assert cfg.source == "builtin"


# --- opening line -----------------------------------------------------------------------------------

def test_outbound_opening_says_who_and_why_and_the_recording_notice():
    who = agent.identity({"settings": {"company_name": "Northwind"}, "persona_name": "Maya"})
    line = outbound_opening_line({"purpose": "aapke renewal", "name": "Ramesh"}, "Maya", True, who)
    assert "Northwind" in line and "Maya" in line
    assert "Yeh call aapke renewal ke baare mein hai." in line
    if who.consent:
        assert line.endswith(who.consent)
    no_purpose = outbound_opening_line({}, "Maya", False, who)
    assert "ke baare mein" not in no_purpose and "Kya abhi ek minute baat kar sakte hain?" in no_purpose
    assert "outbound call" in outbound_opening_instructions({}, "Maya", False, who)


def test_phone_agent_uses_the_outbound_opening_with_a_console_config():
    cfg = console_config.Config("console", {"settings": {"company_name": "Northwind"}, "script": []}, 1)
    inbound = agent.PhoneAgent({}, cfg=cfg)
    outbound = agent.PhoneAgent({"purpose": "EMI reminder"}, cfg=cfg, outbound=True)
    assert outbound.outbound and "EMI reminder" in outbound.opening
    assert "outbound call" in outbound.base_instructions
    assert "outbound call" not in inbound.base_instructions
