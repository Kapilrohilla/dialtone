"""Settings → AI models (KAP-47): catalog, resolver, GET /api/ai-models and ai_models on PATCH /api/workspace."""
import pytest

from aimodels.catalog import AUDIT, PURPOSES, SIM, SUGGEST
from aimodels.resolve import model_for


@pytest.fixture
def keys(settings):
    settings.GOOGLE_API_KEY = "test-key"
    settings.AUDIT_LLM_MODEL = "gemini-audit-env"
    settings.SUGGEST_LLM_MODEL = "gemini-3.6-flash"
    settings.SIM_LLM_MODEL = "gemini-3.6-flash"
    return settings


def test_model_for_falls_back_to_the_env_default(workspace, keys):
    assert model_for(workspace, AUDIT) == "gemini-audit-env"
    assert model_for(None, SUGGEST) == "gemini-3.6-flash"
    workspace.ai_models = {AUDIT: "gemini-3.6-pro", SUGGEST: "not-a-model", SIM: 42}
    assert model_for(workspace, AUDIT) == "gemini-3.6-pro"
    assert model_for(workspace, SUGGEST) == "gemini-3.6-flash"  # unknown model
    assert model_for(workspace, SIM) == "gemini-3.6-flash"  # not a string
    workspace.ai_models = "junk"
    assert model_for(workspace, AUDIT) == "gemini-audit-env"
    # A choice whose API key was removed from .env falls back too.
    workspace.ai_models = {AUDIT: "gemini-3.6-pro"}
    keys.GOOGLE_API_KEY = ""
    assert model_for(workspace, AUDIT) == "gemini-audit-env"


def test_get_lists_purposes_for_every_member(member, workspace, keys):
    workspace.ai_models = {AUDIT: "gemini-3.6-pro"}
    workspace.save()
    for role, can_manage in (("owner", True), ("admin", True), ("editor", False), ("viewer", False)):
        r = member(role).get("/api/ai-models")
        assert r.status_code == 200 and r.json()["can_manage"] is can_manage
    body = r.json()
    assert body["pipeline"] == keys.AGENT_PIPELINE
    assert {"env": "GOOGLE_API_KEY", "provider": "google", "set": True} in body["keys"]
    assert [p["key"] for p in body["purposes"]] == list(PURPOSES)
    audit = body["purposes"][0]
    assert audit["selected"] == "gemini-3.6-pro" and audit["effective"] == "gemini-3.6-pro"
    assert audit["default"] == {"id": "gemini-audit-env", "provider": "", "provider_label": "", "key_env": "",
                                "available": True}
    assert {"id": "gemini-3.6-pro", "provider": "google", "provider_label": "Google", "key_env": "GOOGLE_API_KEY",
            "available": True} in audit["models"]
    suggest = body["purposes"][1]
    assert suggest["selected"] is None and suggest["effective"] == "gemini-3.6-flash"


def test_missing_key_shows_models_disabled(member, workspace, keys):
    keys.GOOGLE_API_KEY = ""
    body = member("owner").get("/api/ai-models").json()
    assert {"env": "GOOGLE_API_KEY", "provider": "google", "set": False} in body["keys"]
    assert all(not m["available"] for p in body["purposes"] for m in p["models"])
    r = member("owner").patch("/api/workspace", {"ai_models": {AUDIT: "gemini-3.6-pro"}}, format="json")
    assert r.status_code == 400 and "GOOGLE_API_KEY" in str(r.json()["ai_models"])


def test_patch_sets_merges_and_clears(member, workspace, keys):
    c = member("admin")
    r = c.patch("/api/workspace", {"ai_models": {AUDIT: "gemini-3.6-pro"}}, format="json")
    assert r.status_code == 200 and r.json()["ai_models"] == {AUDIT: "gemini-3.6-pro"}
    r = c.patch("/api/workspace", {"ai_models": {SIM: "gemini-flash-lite-latest"}}, format="json")
    assert r.json()["ai_models"] == {AUDIT: "gemini-3.6-pro", SIM: "gemini-flash-lite-latest"}
    r = c.patch("/api/workspace", {"ai_models": {AUDIT: None, SIM: ""}}, format="json")
    assert r.status_code == 200 and r.json()["ai_models"] == {}
    workspace.refresh_from_db()
    assert workspace.ai_models == {} and model_for(workspace, AUDIT) == "gemini-audit-env"


@pytest.mark.parametrize("choices", [{"live": "gemini-3.6-pro"}, {AUDIT: "gpt-9"}, {AUDIT: 3}, {AUDIT: ["x"]}])
def test_patch_rejects_invalid_choices(member, workspace, keys, choices):
    r = member("owner").patch("/api/workspace", {"ai_models": choices}, format="json")
    assert r.status_code == 400 and "ai_models" in r.json()
    workspace.refresh_from_db()
    assert workspace.ai_models == {}


@pytest.mark.parametrize("role", ["editor", "viewer"])
def test_editors_and_viewers_cannot_change_models(member, workspace, keys, role):
    r = member(role).patch("/api/workspace", {"ai_models": {AUDIT: "gemini-3.6-pro"}}, format="json")
    assert r.status_code == 403
    workspace.refresh_from_db()
    assert workspace.ai_models == {}


def test_test_chat_receives_the_chosen_model(member, workspace, keys, monkeypatch):
    from tests.test_publish import make_agent
    from voiceagents import simulate as sim

    sent = []
    monkeypatch.setattr(sim, "post_to_sim", lambda url, payload, token, timeout: (sent.append(payload), (200, {}))[1])
    workspace.ai_models = {SIM: "gemini-3.6-pro"}
    workspace.save()
    agent = make_agent(workspace)
    r = member("editor").post(f"/api/agents/{agent.id}/simulate", {"messages": [], "state": None}, format="json")
    assert r.status_code == 200, r.content
    assert sent[0]["model"] == "gemini-3.6-pro"
