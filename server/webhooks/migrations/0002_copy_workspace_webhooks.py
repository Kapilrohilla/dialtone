"""Each workspace's single disposition webhook (Settings → Call handling) becomes an endpoint subscribed to every
event, keeping its URL and signing secret so receivers keep verifying."""
import secrets

from django.db import migrations

EVENTS = ["call.disposition", "call.audit"]


def forwards(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    Endpoint = apps.get_model("webhooks", "Endpoint")
    for ws in Workspace.objects.exclude(webhook_url=""):
        Endpoint.objects.create(workspace=ws, url=ws.webhook_url, description="Moved from Settings → Call handling",
                                events=EVENTS, secret=ws.webhook_secret or secrets.token_hex(32))


def backwards(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    Endpoint = apps.get_model("webhooks", "Endpoint")
    for ws in Workspace.objects.all():
        ep = Endpoint.objects.filter(workspace=ws, is_active=True).order_by("created_at", "id").first()
        if ep is not None:
            ws.webhook_url, ws.webhook_secret = ep.url, ep.secret
            ws.save(update_fields=["webhook_url", "webhook_secret"])


class Migration(migrations.Migration):

    dependencies = [
        ("webhooks", "0001_initial"),
        ("workspaces", "0010_workspace_question_settings"),
    ]

    operations = [migrations.RunPython(forwards, backwards)]
