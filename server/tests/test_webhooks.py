"""Integrations → Webhooks: the endpoint registry, delivery with retries and its log, test events, resend, retention,
and moving the old per-workspace webhook into an endpoint."""
import hashlib
import hmac
from datetime import timedelta
from importlib import import_module
from io import StringIO

import pytest
from django.apps import apps as django_apps
from django.core.management import call_command
from django.utils import timezone

from calls.models import Call
from webhooks import dispatch
from webhooks.models import Delivery, Endpoint

pytestmark = pytest.mark.django_db

URL = "https://hooks.example.com/d"


def create(client, **body):
    return client.post("/api/webhooks/endpoints", {"url": URL, "events": ["call.disposition"], **body}, format="json")


# --- registry ---------------------------------------------------------------------------------------

def test_admin_creates_lists_updates_and_deletes_endpoints(member):
    admin = member("admin")
    r = create(admin, description="CRM sync", events=["call.audit", "call.disposition"])
    assert r.status_code == 201
    ep = r.data
    assert ep["events"] == ["call.disposition", "call.audit"]  # canonical order
    assert ep["status"] == "active" and len(ep["secret"]) == 64 and ep["success_rate_24h"] is None
    body = admin.get("/api/webhooks/endpoints").data
    assert [e["id"] for e in body["endpoints"]] == [ep["id"]] and body["can_manage"] is True
    assert {e["name"] for e in body["events"]} == {"call.disposition", "call.audit"}
    r = admin.patch(f"/api/webhooks/endpoints/{ep['id']}", {"is_active": False}, format="json")
    assert r.status_code == 200 and r.data["status"] == "paused"
    assert admin.delete(f"/api/webhooks/endpoints/{ep['id']}").status_code == 204
    assert not Endpoint.objects.exists()


@pytest.mark.parametrize("body, field", [
    ({"url": "ftp://x"}, "url"),
    ({"events": []}, "events"),
    ({"events": ["call.started"]}, "events"),
])
def test_endpoint_validation(member, body, field):
    r = create(member("admin"), **body)
    assert r.status_code == 400 and field in r.data


def test_only_owners_and_admins_change_endpoints_and_see_secrets(member, workspace, endpoint):
    editor = member("editor")
    body = editor.get("/api/webhooks/endpoints").data
    assert body["endpoints"][0]["secret"] == "" and body["can_manage"] is False
    assert create(editor).status_code == 403
    assert editor.patch(f"/api/webhooks/endpoints/{endpoint.id}", {"is_active": False}, format="json").status_code == 403
    assert editor.post(f"/api/webhooks/endpoints/{endpoint.id}/test").status_code == 403
    assert editor.get("/api/webhooks/deliveries").status_code == 403
    assert member("owner").get("/api/webhooks/endpoints").data["endpoints"][0]["secret"] == "s3cret"


def test_endpoints_are_workspace_scoped(member, other_workspace):
    other = Endpoint.objects.create(workspace=other_workspace, url=URL, events=["call.audit"])
    admin = member("admin")
    assert admin.get("/api/webhooks/endpoints").data["endpoints"] == []
    assert admin.get(f"/api/webhooks/endpoints/{other.id}").status_code == 404
    assert admin.delete(f"/api/webhooks/endpoints/{other.id}").status_code == 404


def test_rotate_secret(member, endpoint):
    r = member("admin").post(f"/api/webhooks/endpoints/{endpoint.id}/rotate-secret")
    assert r.status_code == 200 and r.data["secret"] != "s3cret" and len(r.data["secret"]) == 64


# --- delivery ---------------------------------------------------------------------------------------

def emit(workspace, capture, event="call.disposition", call=None):
    with capture(execute=True):
        return dispatch.emit(workspace.id, event, {"event": event, "at": timezone.now()},
                             call_id=call.id if call else None)


def test_only_active_subscribed_endpoints_receive(workspace, endpoint, webhook_sink, django_capture_on_commit_callbacks):
    Endpoint.objects.create(workspace=workspace, url="https://b.example.com", events=["call.audit"])
    Endpoint.objects.create(workspace=workspace, url="https://c.example.com", events=["call.disposition"],
                            is_active=False)
    emit(workspace, django_capture_on_commit_callbacks)
    assert [r["url"] for r in webhook_sink] == [URL]
    d = Delivery.objects.get()
    assert d.status == Delivery.DELIVERED and d.response_status == 200 and len(d.attempts) == 1
    raw = webhook_sink[0]["raw"]
    assert dispatch.body_of(d.payload) == raw
    assert webhook_sink[0]["headers"]["X-Delivery"] == str(d.id)
    assert webhook_sink[0]["headers"]["X-Signature"] == "sha256=" + hmac.new(b"s3cret", raw, hashlib.sha256).hexdigest()


def test_retries_then_succeeds_and_logs_every_attempt(workspace, endpoint, webhook_sink,
                                                      django_capture_on_commit_callbacks):
    webhook_sink.responses = [(502, "bad gateway", "HTTP 502 Bad Gateway"), (None, "", "Timed out"), (200, "ok", "")]
    emit(workspace, django_capture_on_commit_callbacks)
    d = Delivery.objects.get()
    assert d.status == Delivery.DELIVERED and [a["status_code"] for a in d.attempts] == [502, None, 200]
    assert d.attempts[0]["error"] == "HTTP 502 Bad Gateway" and d.attempts[1]["error"] == "Timed out"
    assert d.attempts[0]["response"] == "bad gateway" and d.finished_at is not None
    endpoint.refresh_from_db()
    assert endpoint.consecutive_failures == 0 and endpoint.status == "active"


def test_giving_up_marks_the_endpoint_failing(workspace, endpoint, webhook_sink, django_capture_on_commit_callbacks):
    webhook_sink.responses = [(502, "", "HTTP 502 Bad Gateway")] * 6
    emit(workspace, django_capture_on_commit_callbacks)
    emit(workspace, django_capture_on_commit_callbacks)
    assert set(Delivery.objects.values_list("status", flat=True)) == {Delivery.FAILED}
    endpoint.refresh_from_db()
    assert endpoint.consecutive_failures == 2 and endpoint.status == "failing"
    assert endpoint.last_error == "HTTP 502 Bad Gateway"
    endpoint.is_active = False
    assert endpoint.status == "paused"


def test_resuming_or_changing_the_url_clears_failures(member, endpoint):
    Endpoint.objects.filter(pk=endpoint.pk).update(consecutive_failures=4, last_error="HTTP 500")
    r = member("admin").patch(f"/api/webhooks/endpoints/{endpoint.id}", {"url": "https://fixed.example.com"},
                              format="json")
    assert r.data["status"] == "active" and r.data["last_error"] == ""


def test_endpoint_row_has_last_delivery_and_success_rate(member, workspace, endpoint, webhook_sink,
                                                         django_capture_on_commit_callbacks):
    webhook_sink.responses = [(200, "", "")] + [(500, "", "HTTP 500")] * 3
    emit(workspace, django_capture_on_commit_callbacks)
    emit(workspace, django_capture_on_commit_callbacks)
    row = member("admin").get("/api/webhooks/endpoints").data["endpoints"][0]
    assert row["sent_24h"] == 2 and row["success_rate_24h"] == 50.0
    assert row["last_delivery"]["status"] == "failed" and row["last_delivery"]["response_status"] == 500


def test_test_event_and_resend(member, endpoint, webhook_sink, django_capture_on_commit_callbacks):
    admin = member("admin")
    endpoint.is_active, endpoint.events = False, ["call.audit"]
    endpoint.save()
    with django_capture_on_commit_callbacks(execute=True):
        r = admin.post(f"/api/webhooks/endpoints/{endpoint.id}/test")
    assert r.status_code == 202 and r.data["event"] == "webhook.test"
    assert webhook_sink[0]["body"]["event"] == "webhook.test" and webhook_sink[0]["headers"]["X-Event"] == "webhook.test"
    with django_capture_on_commit_callbacks(execute=True):
        r = admin.post(f"/api/webhooks/deliveries/{r.data['id']}/resend")
    assert r.status_code == 202 and r.data["resend_of"] is not None
    assert len(webhook_sink) == 2 and webhook_sink[1]["raw"] == webhook_sink[0]["raw"]
    assert webhook_sink[1]["headers"]["X-Delivery"] != webhook_sink[0]["headers"]["X-Delivery"]


def test_delivery_log_filters_and_detail(member, workspace, endpoint, webhook_sink, django_capture_on_commit_callbacks):
    call = Call.objects.create(room="call-abc", workspace=workspace, caller="+919876543210")
    emit(workspace, django_capture_on_commit_callbacks, call=call)
    webhook_sink.responses = [(500, "", "HTTP 500")] * 3
    emit(workspace, django_capture_on_commit_callbacks, event="call.audit")
    admin = member("admin")
    page = admin.get("/api/webhooks/deliveries").data
    assert page["count"] == 2 and page["pages"] == 1
    assert page["results"][0]["event"] == "call.audit"  # newest first
    assert [r["event"] for r in admin.get("/api/webhooks/deliveries?status=failed").data["results"]] == ["call.audit"]
    assert admin.get("/api/webhooks/deliveries?event=call.disposition").data["count"] == 1
    assert admin.get("/api/webhooks/deliveries?q=abc").data["results"][0]["call"]["room"] == "call-abc"
    assert admin.get("/api/webhooks/deliveries?q=98765").data["count"] == 1
    assert admin.get(f"/api/webhooks/deliveries?endpoint={endpoint.id}").data["count"] == 2
    assert admin.get("/api/webhooks/deliveries?status=lost").status_code == 400
    today = timezone.localdate().isoformat()
    assert admin.get(f"/api/webhooks/deliveries?from={today}&to={today}").data["count"] == 2
    failed = page["results"][0]
    detail = admin.get(f"/api/webhooks/deliveries/{failed['id']}").data
    assert [a["n"] for a in detail["attempt_log"]] == [1, 2, 3]
    assert detail["request"]["headers"]["X-Event"] == "call.audit" and detail["request"]["body"]["event"] == "call.audit"


def test_delivery_log_is_workspace_scoped(member, other_workspace, webhook_sink, django_capture_on_commit_callbacks):
    Endpoint.objects.create(workspace=other_workspace, url=URL, events=["call.audit"])
    emit(other_workspace, django_capture_on_commit_callbacks, event="call.audit")
    d = Delivery.objects.get()
    admin = member("admin")
    assert admin.get("/api/webhooks/deliveries").data["count"] == 0
    assert admin.get(f"/api/webhooks/deliveries/{d.id}").status_code == 404
    assert admin.post(f"/api/webhooks/deliveries/{d.id}/resend").status_code == 404


def test_real_post_reports_connection_errors():
    code, text, error = dispatch._post("http://127.0.0.1:9/nothing-listens", {}, b"{}")
    assert code is None and text == "" and error


def test_purge_deletes_old_deliveries(workspace, endpoint, webhook_sink, django_capture_on_commit_callbacks):
    emit(workspace, django_capture_on_commit_callbacks)
    emit(workspace, django_capture_on_commit_callbacks)
    old = Delivery.objects.first()
    Delivery.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=100))
    out = StringIO()
    call_command("purge_old_call_data", "--days", "90", stdout=out)
    assert "Deleted 1 webhook deliveries" in out.getvalue()
    assert Delivery.objects.count() == 1 and not Delivery.objects.filter(pk=old.pk).exists()


# --- moving the old workspace webhook ---------------------------------------------------------------

def test_migration_moves_the_workspace_webhook_to_an_endpoint(workspace):
    """The workspace columns are gone from the current model, so a stand-in plays the old Workspace."""
    copy = import_module("webhooks.migrations.0002_copy_workspace_webhooks")

    class FakeWorkspace:
        def __init__(self, ws, url, secret):
            self.pk, self.id, self.webhook_url, self.webhook_secret = ws.pk, ws.pk, url, secret

    class Manager:
        def exclude(self, webhook_url):
            return [FakeWorkspace(workspace, "https://old.example.com/hook", "oldsecret")]

    class FakeApps:
        def get_model(self, app, name):
            if name == "Workspace":
                return type("W", (), {"objects": Manager()})
            return django_apps.get_model(app, name)

    original = Endpoint.objects.create
    created = []

    def create_(**kw):
        kw["workspace"] = workspace
        created.append(original(**kw))
        return created[-1]

    Endpoint.objects.create = create_
    try:
        copy.forwards(FakeApps(), None)
    finally:
        Endpoint.objects.create = original
    [ep] = created
    assert ep.url == "https://old.example.com/hook" and ep.secret == "oldsecret"
    assert ep.events == ["call.disposition", "call.audit"] and ep.is_active
