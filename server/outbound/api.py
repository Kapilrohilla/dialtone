"""Console API for outbound calling (KAP-49 phase 1).

Trunks: GET/POST /api/outbound-trunks, GET/PATCH/DELETE /api/outbound-trunks/<id>,
        POST /api/outbound-trunks/<id>/test-call            (admins manage trunks; members read)
Calls:  POST /api/calls/outbound, GET /api/calls/outbound/<id>, POST /api/calls/outbound/<id>/hang-up
"""

import logging
import re

from asgiref.sync import async_to_sync
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from calls.models import Call
from calls.numbers import e164, same_number, strip_nul
from voiceagents.models import Agent
from workspaces.permissions import CanEdit, CanManageTeam, IsMember, workspace_for

from . import sip
from .models import CallAttempt, OutboundTrunk, attempt_room, expire_stuck
from .window import in_calling_hours, window_label

logger = logging.getLogger(__name__)

MAX_LEAD_FIELDS = 30
LEAD_KEY = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,39}$")
LEAD_VALUE_MAX = 500


def _text(data, key, max_len, required=False, label=None):
    value = data.get(key, "")
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise ValidationError({key: ["Must be text."]})
    value = strip_nul(value).strip()
    if required and not value:
        raise ValidationError({key: [f"Enter {label or key}."]})
    if len(value) > max_len:
        raise ValidationError({key: [f"At most {max_len} characters."]})
    return value


# --- trunks -----------------------------------------------------------------------------------------

def active_attempts(trunk) -> int:
    return trunk.attempts.filter(status__in=CallAttempt.ACTIVE).count()


def trunk_data(trunk) -> dict:
    return {
        "id": trunk.id,
        "phone_number": trunk.phone_number,
        "name": trunk.name,
        "address": trunk.address,
        "transport": trunk.transport,
        "auth_username": trunk.auth_username,
        "has_password": bool(trunk.auth_password),
        "max_channels": trunk.max_channels,
        "number_series": trunk.number_series,
        "active_calls": active_attempts(trunk),
        "last_test": {"at": trunk.last_test_at, "ok": trunk.last_test_ok, "detail": trunk.last_test_detail}
        if trunk.last_test_at else None,
        "updated_at": trunk.updated_at,
    }


def _clean_trunk(data, trunk=None) -> dict:
    """Validated trunk fields from a request body; on update (trunk given) only the fields present."""
    if not isinstance(data, dict):
        raise ValidationError({"detail": "Send a JSON object."})
    partial = trunk is not None
    out = {}
    if not partial or "phone_number" in data:
        number = e164(data.get("phone_number"))
        if number is None:
            raise ValidationError({"phone_number": ["Enter a phone number like +91 80 4718 2200."]})
        out["phone_number"] = number
    if not partial or "address" in data:
        address = _text(data, "address", 255, required=True, label="the SIP address")
        address = address.removeprefix("sip:").strip()
        if not re.fullmatch(r"[A-Za-z0-9.-]+(:\d{1,5})?", address):
            raise ValidationError({"address": ["Enter a host name like example.pstn.twilio.com."]})
        out["address"] = address
    if "name" in data:
        out["name"] = _text(data, "name", 100)
    if "transport" in data:
        if data["transport"] not in dict(OutboundTrunk.TRANSPORTS):
            raise ValidationError({"transport": ["Choose auto, udp, tcp or tls."]})
        out["transport"] = data["transport"]
    if "auth_username" in data:
        out["auth_username"] = _text(data, "auth_username", 255)
    if "auth_password" in data and data["auth_password"] not in (None, ""):
        # Blank on update keeps the saved password; it is never sent back to the console.
        out["auth_password"] = _text(data, "auth_password", 255)
    if "max_channels" in data:
        n = data["max_channels"]
        if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= 500:
            raise ValidationError({"max_channels": ["Enter a whole number from 1 to 500."]})
        out["max_channels"] = n
    if "number_series" in data:
        if data["number_series"] not in dict(OutboundTrunk.SERIES):
            raise ValidationError({"number_series": ["Choose regular, 1600 or 140."]})
        out["number_series"] = data["number_series"]
    return out


def _sync_trunk(trunk):
    """Push the trunk to LiveKit; 502 Response on failure, else None (and the id is stored)."""
    try:
        trunk.livekit_trunk_id = async_to_sync(sip.save_trunk)(trunk)
    except Exception:
        logger.exception("saving the LiveKit outbound trunk failed")
        return Response({"detail": "The call server refused the trunk; check the SIP address and try again."},
                        status=502)
    return None


class _TrunkBase(APIView):
    def get_permissions(self):
        return [CanManageTeam()] if self.request.method not in ("GET", "HEAD", "OPTIONS") else [IsMember()]

    def trunk(self, pk):
        return get_object_or_404(OutboundTrunk.objects.select_related("workspace"), pk=pk,
                                 workspace=workspace_for(self.request))


class TrunkListView(_TrunkBase):
    def get(self, request):
        expire_stuck(CallAttempt.objects.filter(workspace=workspace_for(request)))
        trunks = OutboundTrunk.objects.filter(workspace=workspace_for(request))
        return Response([trunk_data(t) for t in trunks])

    def post(self, request):
        workspace = workspace_for(request)
        fields = _clean_trunk(request.data)
        if OutboundTrunk.objects.filter(phone_number=fields["phone_number"]).exists():
            raise ValidationError({"phone_number": ["This number already has an outbound trunk."]})
        trunk = OutboundTrunk(workspace=workspace, updated_by=request.user, **fields)
        if error := _sync_trunk(trunk):
            return error
        try:
            trunk.save()
        except IntegrityError:
            async_to_sync(sip.delete_trunk)(trunk.livekit_trunk_id)
            raise ValidationError({"phone_number": ["This number already has an outbound trunk."]})
        return Response(trunk_data(trunk), status=status.HTTP_201_CREATED)


class TrunkDetailView(_TrunkBase):
    def get(self, request, pk):
        return Response(trunk_data(self.trunk(pk)))

    def patch(self, request, pk):
        trunk = self.trunk(pk)
        fields = _clean_trunk(request.data, trunk)
        if "phone_number" in fields and OutboundTrunk.objects.filter(
                phone_number=fields["phone_number"]).exclude(pk=trunk.pk).exists():
            raise ValidationError({"phone_number": ["This number already has an outbound trunk."]})
        for k, v in fields.items():
            setattr(trunk, k, v)
        trunk.updated_by = request.user
        if error := _sync_trunk(trunk):
            return error
        trunk.save()
        return Response(trunk_data(trunk))

    def delete(self, request, pk):
        trunk = self.trunk(pk)
        if active_attempts(trunk):
            return Response({"detail": "Calls are in progress on this number; try again when they end."},
                            status=409)
        if trunk.livekit_trunk_id:
            try:
                async_to_sync(sip.delete_trunk)(trunk.livekit_trunk_id)
            except Exception:
                # Already gone in LiveKit is fine; anything else leaves an orphan trunk, which is harmless.
                logger.warning("deleting the LiveKit outbound trunk failed", exc_info=True)
        trunk.delete()
        return Response(status=204)


class TrunkTestCallView(_TrunkBase):
    """Ring a number through the trunk (no agent) to check the carrier accepts our calls."""

    def post(self, request, pk):
        trunk = self.trunk(pk)
        data = request.data if isinstance(request.data, dict) else {}
        to = e164(data.get("phone"))
        if to is None:
            raise ValidationError({"phone": ["Enter the phone number to ring."]})
        if not trunk.livekit_trunk_id:
            return Response({"detail": "Save the trunk first."}, status=409)
        if not in_calling_hours():
            return conflict("outside_hours", f"Test calls can only be placed {window_label()}.")
        result = async_to_sync(sip.test_call)(trunk.livekit_trunk_id, to)
        code = result.get("sip_status_code")
        trunk.last_test_at = timezone.now()
        trunk.last_test_ok = bool(result.get("ok"))
        trunk.last_test_detail = (f"SIP {code}: " if code else "") + str(result.get("detail") or "")[:200]
        trunk.save(update_fields=["last_test_at", "last_test_ok", "last_test_detail"])
        return Response({**result, "trunk": trunk_data(trunk)})


# --- calls ------------------------------------------------------------------------------------------

def attempt_data(attempt, sip_status: str | None = None) -> dict:
    call = Call.objects.filter(attempt=attempt).only("room").first()
    return {
        "id": attempt.id,
        "room": attempt.room,
        "phone": attempt.phone,
        "name": attempt.name,
        "from_number": attempt.from_number,
        "agent_id": attempt.agent_id,
        "status": attempt.status,
        # While dialing: the carrier's progress ("dialing", "ringing"), when the call server knows it.
        "progress": sip_status,
        "sip_status_code": attempt.sip_status_code,
        "sip_status": attempt.sip_status,
        "error": attempt.error,
        "created_at": attempt.created_at,
        "dialed_at": attempt.dialed_at,
        "answered_at": attempt.answered_at,
        "ended_at": attempt.ended_at,
        "call_room": call.room if call else None,
    }


def clean_lead(raw) -> dict:
    if raw in (None, ""):
        return {}
    if not isinstance(raw, dict):
        raise ValidationError({"lead": ["Must be an object of field: value."]})
    if len(raw) > MAX_LEAD_FIELDS:
        raise ValidationError({"lead": [f"At most {MAX_LEAD_FIELDS} fields."]})
    lead = {}
    for key, value in raw.items():
        key = strip_nul(str(key)).strip()
        if not LEAD_KEY.match(key):
            raise ValidationError({"lead": [f"“{key}” isn't a valid field name: use letters, digits and _."]})
        if isinstance(value, bool) or value is None or isinstance(value, (int, float)):
            lead[key] = value
        elif isinstance(value, str):
            value = strip_nul(value).strip()
            if len(value) > LEAD_VALUE_MAX:
                raise ValidationError({"lead": [f"“{key}” is longer than {LEAD_VALUE_MAX} characters."]})
            lead[key] = value
        else:
            raise ValidationError({"lead": [f"“{key}” must be text, a number or true/false."]})
    return lead


def pick_trunk(workspace, agent, trunk_id):
    trunks = OutboundTrunk.objects.filter(workspace=workspace).exclude(livekit_trunk_id="")
    if trunk_id not in (None, ""):
        if isinstance(trunk_id, bool) or not isinstance(trunk_id, int):
            raise ValidationError({"trunk_id": ["Choose a number to call from."]})
        trunk = trunks.filter(pk=trunk_id).first()
        if trunk is None:
            raise ValidationError({"trunk_id": ["Choose a number to call from."]})
        return trunk
    trunks = list(trunks)
    # The agent's own number when it can place calls, else the only outbound number.
    own = [t for t in trunks if agent.phone_number and same_number(t.phone_number, agent.phone_number)]
    if own:
        return own[0]
    return trunks[0] if len(trunks) == 1 else None


class _CallsBase(APIView):
    def get_permissions(self):
        return [CanEdit()] if self.request.method not in ("GET", "HEAD", "OPTIONS") else [IsMember()]

    def attempt(self, pk):
        return get_object_or_404(CallAttempt, pk=pk, workspace=workspace_for(self.request))


def conflict(code, detail):
    return Response({"code": code, "detail": detail}, status=409)


class OutboundCallView(_CallsBase):
    """Place one call: the published agent rings `phone` through an outbound trunk."""

    def post(self, request):
        workspace = workspace_for(request)
        data = request.data if isinstance(request.data, dict) else {}
        phone = e164(data.get("phone"))
        if phone is None:
            raise ValidationError({"phone": ["Enter a phone number like +91 98201 45567."]})
        name = _text(data, "name", 200)
        lead = clean_lead(data.get("lead"))
        if name:
            lead.setdefault("name", name)

        agent_id = data.get("agent_id")
        agents = Agent.objects.filter(workspace=workspace).select_related("published_version")
        if agent_id not in (None, ""):
            if isinstance(agent_id, bool) or not isinstance(agent_id, int):
                raise ValidationError({"agent_id": ["Choose an agent."]})
            agent = get_object_or_404(agents, pk=agent_id)
        else:
            agent = agents.filter(status=Agent.PUBLISHED).first()
            if agent is None:
                return conflict("not_published", "Publish an agent first: calls run the published version.")
        if agent.status != Agent.PUBLISHED or agent.published_version is None:
            return conflict("not_published", "Publish this agent first: calls run the published version.")

        trunk = pick_trunk(workspace, agent, data.get("trunk_id"))
        if trunk is None:
            return conflict("no_trunk", "Set up an outbound number in Settings, Phone numbers, first.")
        if not in_calling_hours():
            return conflict("outside_hours", f"Calls can only be placed {window_label()}.")

        with transaction.atomic():
            # Lock the trunk so two calls at once can't both take its last channel.
            OutboundTrunk.objects.select_for_update().filter(pk=trunk.pk).first()
            expire_stuck(trunk.attempts.all())
            if active_attempts(trunk) >= trunk.max_channels:
                return conflict("trunk_busy", f"All {trunk.max_channels} channels on {trunk.phone_number} "
                                              "are in use; try again when a call ends.")
            attempt = CallAttempt.objects.create(
                workspace=workspace, agent=agent, agent_version=agent.published_version, trunk=trunk,
                phone=phone, from_number=trunk.phone_number, name=name, lead=lead, created_by=request.user,
            )
            room = attempt_room(attempt.id)
            # The Call row exists from the start, so an unanswered call still shows in Call history.
            Call.objects.create(
                room=room, workspace=workspace, agent_version=agent.published_version, caller=phone,
                called=trunk.phone_number, direction=Call.OUTBOUND, attempt=attempt,
            )
        metadata = {
            "outbound": {
                "attempt_id": attempt.id,
                "agent_id": agent.id,
                "phone": phone,
                "trunk_id": trunk.livekit_trunk_id,
            },
            "lead": lead,
        }
        try:
            async_to_sync(sip.dispatch)(room, metadata)
        except Exception:
            logger.exception("dispatching the outbound call failed", extra={"room": room})
            attempt.finish(CallAttempt.FAILED, error="The call server couldn't start the call.")
            return Response({"detail": "The call server couldn't start the call; try again.",
                             "attempt": attempt_data(attempt)}, status=502)
        return Response(attempt_data(attempt), status=status.HTTP_201_CREATED)


class OutboundCallDetailView(_CallsBase):
    def get(self, request, pk):
        attempt = self.attempt(pk)
        if attempt.is_stuck():
            expire_stuck(CallAttempt.objects.filter(pk=attempt.pk))
            attempt.refresh_from_db()
        progress = None
        if attempt.status == CallAttempt.DIALING:
            try:
                progress = async_to_sync(sip.sip_call_status)(attempt.room)
            except Exception:
                logger.warning("reading the dial progress failed", exc_info=True)
        return Response(attempt_data(attempt, progress))


class OutboundHangUpView(_CallsBase):
    def post(self, request, pk):
        attempt = self.attempt(pk)
        if attempt.status in CallAttempt.FINAL:
            return Response(attempt_data(attempt))
        try:
            async_to_sync(sip.hang_up)(attempt.room)
        except Exception:
            # The room may not exist yet (still queued) or be gone already; the status still moves on.
            logger.warning("hanging up the outbound call failed", exc_info=True)
        if attempt.status == CallAttempt.ANSWERED:
            attempt.finish(CallAttempt.COMPLETED, only_from=[CallAttempt.ANSWERED])
        elif not attempt.finish(CallAttempt.CANCELED, error="Hung up from the console before it was answered.",
                                only_from=[CallAttempt.QUEUED, CallAttempt.DIALING]):
            # Answered meanwhile: the room is gone, so that call is over too.
            attempt.finish(CallAttempt.COMPLETED, only_from=[CallAttempt.ANSWERED])
        return Response(attempt_data(attempt))


def config_for_attempt(attempt_id: int, agent_id: int, room: str):
    """(agent, version) an outbound room runs, or None when the room, attempt and agent don't match."""
    attempt = (
        CallAttempt.objects.select_related("agent__workspace", "agent_version").filter(pk=attempt_id).first()
    )
    if attempt is None or attempt.agent_id != agent_id or attempt.room != room:
        return None
    # Hung up, given up on or already over: the agent must not dial.
    if attempt.status not in (CallAttempt.QUEUED, CallAttempt.DIALING):
        return None
    version = attempt.agent_version or attempt.agent.published_version
    if version is None or attempt.agent.status == Agent.ARCHIVED:
        return None
    return attempt, version
