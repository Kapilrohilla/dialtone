"""Outbound calling (KAP-49): the SIP trunk a number places calls through, and each call the agent places.

An attempt is one dial of one number. The console's "Call now" creates it; later the campaign dialer will
too. The agent is dispatched to room `out-<attempt id>`, dials the number itself and reports how the dial
went (runtime API); the Call row for the room links back to the attempt.
"""

from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone

ROOM_PREFIX = "out-"


def attempt_room(attempt_id: int) -> str:
    return f"{ROOM_PREFIX}{attempt_id}"


def room_attempt_id(room: str) -> int | None:
    """The attempt an `out-<id>` room was made for, or None for any other room."""
    if not isinstance(room, str) or not room.startswith(ROOM_PREFIX):
        return None
    tail = room[len(ROOM_PREFIX):]
    return int(tail) if tail.isdigit() else None


class OutboundTrunk(models.Model):
    """The carrier trunk one of the workspace's numbers places calls through (a LiveKit outbound trunk).
    Provider-agnostic: switching carriers is a change of address and credentials, not code."""

    AUTO, UDP, TCP, TLS = "auto", "udp", "tcp", "tls"
    TRANSPORTS = [(AUTO, "Auto"), (UDP, "UDP"), (TCP, "TCP"), (TLS, "TLS")]
    # Indian caller ID series: 140 for promotional calls, 1600 for transactional/service calls.
    REGULAR, SERIES_1600, SERIES_140 = "regular", "1600", "140"
    SERIES = [(REGULAR, "Regular"), (SERIES_1600, "1600 series"), (SERIES_140, "140 series")]

    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="outbound_trunks")
    # E.164 ("+918047182200"); the caller ID the called person sees.
    phone_number = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=100, blank=True)
    address = models.CharField(max_length=255)  # the carrier's SIP host, e.g. "example.pstn.twilio.com"
    transport = models.CharField(max_length=4, choices=TRANSPORTS, default=AUTO)
    auth_username = models.CharField(max_length=255, blank=True)
    # Sent to LiveKit, never returned by the API.
    auth_password = models.CharField(max_length=255, blank=True)
    max_channels = models.PositiveIntegerField(default=5)
    number_series = models.CharField(max_length=8, choices=SERIES, default=REGULAR)
    livekit_trunk_id = models.CharField(max_length=64, blank=True)
    last_test_at = models.DateTimeField(null=True, blank=True)
    last_test_ok = models.BooleanField(null=True, blank=True)
    last_test_detail = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["phone_number"]

    def __str__(self):
        return self.phone_number


class CallAttempt(models.Model):
    QUEUED, DIALING, ANSWERED, COMPLETED = "queued", "dialing", "answered", "completed"
    BUSY, NO_ANSWER, FAILED, CANCELED = "busy", "no_answer", "failed", "canceled"
    STATUSES = [
        (QUEUED, "Queued"), (DIALING, "Dialing"), (ANSWERED, "Answered"), (COMPLETED, "Completed"),
        (BUSY, "Busy"), (NO_ANSWER, "No answer"), (FAILED, "Failed"), (CANCELED, "Canceled"),
    ]
    # Still holding (or about to hold) a channel on the trunk.
    ACTIVE = (QUEUED, DIALING, ANSWERED)
    FINAL = (COMPLETED, BUSY, NO_ANSWER, FAILED, CANCELED)
    # An attempt the agent never picked up (worker down, dispatch lost) stops counting after this long.
    STUCK_AFTER = timedelta(minutes=2)
    # An answered call whose end we never heard of (missed webhook) stops holding its channel after this long: the
    # agent caps calls at 30 minutes (agent/outbound.py MAX_CALL_S).
    ANSWERED_STUCK_AFTER = timedelta(minutes=35)

    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="call_attempts")
    agent = models.ForeignKey("voiceagents.Agent", on_delete=models.CASCADE, related_name="call_attempts")
    # The published version the call runs; set when the attempt is made, never moved by a later publish.
    agent_version = models.ForeignKey(
        "voiceagents.AgentVersion", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    trunk = models.ForeignKey(OutboundTrunk, null=True, blank=True, on_delete=models.SET_NULL, related_name="attempts")
    phone = models.CharField(max_length=20)  # E.164, the number dialled
    from_number = models.CharField(max_length=20, blank=True)  # the caller ID used
    name = models.CharField(max_length=200, blank=True)
    lead = models.JSONField(default=dict, blank=True)  # reaches the agent as the lead record
    status = models.CharField(max_length=10, choices=STATUSES, default=QUEUED, db_index=True)
    sip_status_code = models.PositiveIntegerField(null=True, blank=True)
    sip_status = models.CharField(max_length=120, blank=True)
    error = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    dialed_at = models.DateTimeField(null=True, blank=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.room} {self.phone}"

    @property
    def room(self) -> str:
        return attempt_room(self.id)

    def is_stuck(self, now=None) -> bool:
        """Never picked up by an agent (queued) or never reported back (dialing) for too long."""
        now = now or timezone.now()
        if self.status == self.QUEUED:
            return now - self.created_at > self.STUCK_AFTER
        if self.status == self.DIALING:
            return now - (self.dialed_at or self.created_at) > self.STUCK_AFTER
        if self.status == self.ANSWERED:
            return now - (self.answered_at or self.created_at) > self.ANSWERED_STUCK_AFTER
        return False

    def finish(self, status: str, *, error: str = "", at=None, only_from=None) -> bool:
        """Move to a final status unless it is already final (or, with `only_from`, no longer one of those
        statuses); returns whether it changed. The check and the write are one UPDATE, so a report that lands
        meanwhile is never overwritten."""
        allowed = [s for s in (only_from or self.ACTIVE) if s not in self.FINAL]
        at = at or timezone.now()
        fields = {"status": status, "ended_at": at}
        if error and not self.error:
            fields["error"] = error[:255]
        changed = CallAttempt.objects.filter(pk=self.pk, status__in=allowed).update(**fields)
        self.refresh_from_db()
        return bool(changed)

    def room_ended(self, at=None) -> bool:
        """The room is gone: an answered call is complete; one still queued or dialing never connected."""
        if self.status == self.ANSWERED:
            return self.finish(self.COMPLETED, at=at, only_from=[self.ANSWERED])
        if self.status == self.QUEUED:
            return self.finish(self.FAILED, error="The agent never picked up the call.", at=at, only_from=[self.QUEUED])
        if self.status == self.DIALING:
            return self.finish(self.CANCELED, error="The call ended before it was answered.", at=at,
                               only_from=[self.DIALING])
        return False


def expire_stuck(qs=None) -> int:
    """Settle attempts stuck holding a trunk channel: never picked up or never reported back (failed), or answered
    with no end heard of (completed). Returns how many."""
    now = timezone.now()
    qs = qs if qs is not None else CallAttempt.objects.all()
    n = 0
    for a in qs.filter(status__in=CallAttempt.ACTIVE):
        if not a.is_stuck(now):
            continue
        if a.status == CallAttempt.ANSWERED:
            n += a.finish(CallAttempt.COMPLETED, at=now, only_from=[CallAttempt.ANSWERED])
        else:
            n += a.finish(CallAttempt.FAILED, error="No word from the agent; the call was given up.", at=now,
                          only_from=[a.status])
    return n
