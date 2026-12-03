"""LiveKit calls for outbound calling: trunks, agent dispatch, test calls and hang-up.

Each function opens its own client and closes it; the API reaches them only as module attributes so tests can
monkeypatch them. They raise on failure (the caller turns that into a 502)."""

import asyncio
import json
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from livekit import api

logger = logging.getLogger(__name__)

TRANSPORTS = {
    "auto": api.SIPTransport.SIP_TRANSPORT_AUTO,
    "udp": api.SIPTransport.SIP_TRANSPORT_UDP,
    "tcp": api.SIPTransport.SIP_TRANSPORT_TCP,
    "tls": api.SIPTransport.SIP_TRANSPORT_TLS,
}
TEST_RING_S = 25
TEST_HOLD_S = 3  # after the test call is answered, how long it stays up before we hang up


def _client() -> api.LiveKitAPI:
    return api.LiveKitAPI(settings.LIVEKIT_URL, settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)


def trunk_name(trunk) -> str:
    return f"dialtone-{trunk.workspace.slug}-{trunk.phone_number.lstrip('+')}"[:100]


async def save_trunk(trunk) -> str:
    """Create the LiveKit outbound trunk, or update it when it exists. Returns the LiveKit trunk id."""
    lk = _client()
    try:
        fields = {
            "name": trunk_name(trunk),
            "address": trunk.address,
            "transport": TRANSPORTS.get(trunk.transport, TRANSPORTS["auto"]),
            "numbers": [trunk.phone_number],
            "auth_username": trunk.auth_username,
            "auth_password": trunk.auth_password,
        }
        if trunk.livekit_trunk_id:
            info = await lk.sip.update_sip_outbound_trunk_fields(trunk.livekit_trunk_id, **fields)
        else:
            info = await lk.sip.create_sip_outbound_trunk(
                api.CreateSIPOutboundTrunkRequest(trunk=api.SIPOutboundTrunkInfo(**fields))
            )
        return info.sip_trunk_id
    finally:
        await lk.aclose()


async def delete_trunk(livekit_trunk_id: str) -> None:
    lk = _client()
    try:
        await lk.sip.delete_sip_trunk(api.DeleteSIPTrunkRequest(sip_trunk_id=livekit_trunk_id))
    finally:
        await lk.aclose()


async def dispatch(room: str, metadata: dict) -> None:
    """Dispatch the voice agent worker to `room` (LiveKit creates the room); the agent dials from there."""
    lk = _client()
    try:
        await lk.agent_dispatch.create_dispatch(
            api.CreateAgentDispatchRequest(agent_name=settings.AGENT_NAME, room=room, metadata=json.dumps(metadata))
        )
    finally:
        await lk.aclose()


async def hang_up(room: str) -> None:
    """Delete the room: hangs up the call, or cancels the dial while it is still ringing."""
    lk = _client()
    try:
        await lk.room.delete_room(api.DeleteRoomRequest(room=room))
    finally:
        await lk.aclose()


async def sip_call_status(room: str) -> str | None:
    """The dialled participant's `sip.callStatus` (dialing, ringing, active, hangup), None when there is none."""
    lk = _client()
    try:
        parts = (await lk.room.list_participants(api.ListParticipantsRequest(room=room))).participants
    finally:
        await lk.aclose()
    for p in parts:
        status = p.attributes.get("sip.callStatus")
        if status:
            return status
    return None


def sip_error(e: Exception) -> tuple[int | None, str]:
    """(SIP status code, status text) from a failed CreateSIPParticipant, as far as LiveKit reports them."""
    meta = getattr(e, "metadata", None) or {}
    raw = meta.get("sip_status_code") if isinstance(meta, dict) else None
    code = int(raw) if isinstance(raw, str) and raw.isdigit() else None
    text = (meta.get("sip_status") if isinstance(meta, dict) else None) or getattr(e, "message", None) or str(e)
    return code, str(text)[:120]


async def test_call(livekit_trunk_id: str, to: str) -> dict:
    """Ring `to` through the trunk with no agent; hang up shortly after it's answered.
    Returns {"ok", "sip_status_code", "detail"}; never raises."""
    room = f"trunk-test-{secrets.token_hex(4)}"
    lk = _client()
    try:
        try:
            await lk.sip.create_sip_participant(
                api.CreateSIPParticipantRequest(
                    sip_trunk_id=livekit_trunk_id,
                    sip_call_to=to,
                    room_name=room,
                    participant_identity="trunk-test",
                    participant_name="Trunk test",
                    wait_until_answered=True,
                    ringing_timeout=timedelta(seconds=TEST_RING_S),
                ),
                timeout=TEST_RING_S + 10,
            )
        except Exception as e:
            code, text = sip_error(e)
            logger.warning("outbound trunk test call failed", extra={"sip_status_code": code, "detail": text})
            return {"ok": False, "sip_status_code": code, "detail": text}
        await asyncio.sleep(TEST_HOLD_S)
        return {"ok": True, "sip_status_code": 200, "detail": "Answered"}
    finally:
        try:
            await lk.room.delete_room(api.DeleteRoomRequest(room=room))
        except Exception:
            pass
        await lk.aclose()
