"""Webhook endpoints a workspace registers (Integrations → Webhooks) and the log of every delivery to them."""
import secrets

from django.conf import settings
from django.db import models

DISPOSITION, AUDIT, TEST = "call.disposition", "call.audit", "webhook.test"
# The events an endpoint can subscribe to; `webhook.test` is only sent on request and needs no subscription.
EVENTS = {
    DISPOSITION: "When a call's outcome is set or changed",
    AUDIT: "When the AI finishes scoring a call",
}


def new_secret() -> str:
    return secrets.token_hex(32)


class Endpoint(models.Model):
    ACTIVE, PAUSED, FAILING = "active", "paused", "failing"

    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="webhook_endpoints")
    url = models.URLField(max_length=500)
    description = models.CharField(max_length=200, blank=True, default="")
    events = models.JSONField(default=list)  # subscribed event names, a subset of EVENTS
    secret = models.CharField(max_length=64, default=new_secret)  # signs every body (X-Signature)
    is_active = models.BooleanField(default=True)
    # Deliveries in a row that gave up after every retry; any success resets it. 1+ shows the endpoint as failing.
    consecutive_failures = models.PositiveIntegerField(default=0)
    last_error = models.CharField(max_length=300, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return self.url

    @property
    def status(self) -> str:
        if not self.is_active:
            return self.PAUSED
        return self.FAILING if self.consecutive_failures else self.ACTIVE


class Delivery(models.Model):
    """One event sent to one endpoint, with every attempt. A resend is a new delivery pointing at the original."""

    PENDING, RETRYING, DELIVERED, FAILED = "pending", "retrying", "delivered", "failed"
    STATUSES = [(s, s.capitalize()) for s in (PENDING, RETRYING, DELIVERED, FAILED)]

    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="webhook_deliveries")
    endpoint = models.ForeignKey(Endpoint, on_delete=models.CASCADE, related_name="deliveries")
    event = models.CharField(max_length=40, db_index=True)
    call = models.ForeignKey("calls.Call", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    url = models.URLField(max_length=500)  # where it was sent, in case the endpoint's URL changes later
    payload = models.JSONField()  # the body exactly as sent (re-serialised the same way on every attempt)
    status = models.CharField(max_length=10, choices=STATUSES, default=PENDING, db_index=True)
    # [{"n", "at", "status_code" | None, "duration_ms", "error", "response"}], oldest first
    attempts = models.JSONField(default=list, blank=True)
    response_status = models.PositiveSmallIntegerField(null=True, blank=True)  # of the last attempt
    duration_ms = models.PositiveIntegerField(null=True, blank=True)  # all attempts, waits excluded
    resend_of = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["workspace", "-created_at"])]

    def __str__(self) -> str:
        return f"{self.event} → {self.url} ({self.status})"
