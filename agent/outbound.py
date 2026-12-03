"""Outbound calls (KAP-49): the console dispatches the agent to room `out-<attempt id>` with metadata

  {"outbound": {"attempt_id", "agent_id", "phone", "trunk_id"}, "lead": {...}}

and the agent dials the number itself (CreateSIPParticipant through the number's outbound trunk), then
reports how the dial went to the console: dialing, then answered, busy, no_answer or failed with the SIP
status. Busy is 486/600/603, no answer 408/480/487 (and a ringing timeout), anything else failed.
"""

import asyncio
import logging
from dataclasses import dataclass
from datetime import timedelta

import aiohttp
from livekit import api

from console_config import runtime_token

logger = logging.getLogger("phone-agent")

RING_TIMEOUT_S = 30
MAX_CALL_S = 30 * 60
BUSY = {486, 600, 603}
NO_ANSWER = {408, 480, 487}


@dataclass(frozen=True)
class OutboundCall:
    attempt_id: int
    agent_id: int
    phone: str
    trunk_id: str

    @property
    def identity(self) -> str:
        """The dialled person's participant identity in the room."""
        return f"callee-{self.attempt_id}"


@dataclass(frozen=True)
class DialResult:
    status: str  # answered | busy | no_answer | failed
    sip_status_code: int | None = None
    sip_status: str = ""


def _positive_int(value) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else None


def outbound_call(metadata: dict) -> OutboundCall | None:
    """The outbound call this job is for, or None (an inbound call or a voice test)."""
    raw = metadata.get("outbound") if isinstance(metadata, dict) else None
    if not isinstance(raw, dict):
        return None
    attempt_id, agent_id = _positive_int(raw.get("attempt_id")), _positive_int(raw.get("agent_id"))
    phone, trunk_id = raw.get("phone"), raw.get("trunk_id")
    if attempt_id is None or agent_id is None:
        return None
    if not isinstance(phone, str) or not phone.strip() or not isinstance(trunk_id, str) or not trunk_id:
        return None
    return OutboundCall(attempt_id, agent_id, phone.strip(), trunk_id)


def status_for(code: int | None) -> str:
    if code in BUSY:
        return "busy"
    if code in NO_ANSWER:
        return "no_answer"
    return "failed"


def sip_error(e: Exception) -> tuple[int | None, str]:
    """(SIP status code, status text) of a failed CreateSIPParticipant (LiveKit puts them in the error metadata)."""
    meta = getattr(e, "metadata", None)
    meta = meta if isinstance(meta, dict) else {}
    raw = meta.get("sip_status_code")
    code = int(raw) if isinstance(raw, str) and raw.isdigit() else (raw if isinstance(raw, int) else None)
    text = meta.get("sip_status") or getattr(e, "message", None) or str(e) or type(e).__name__
    return code, str(text)[:120]


async def dial(sip_service, room: str, call: OutboundCall, ring_timeout_s: int = RING_TIMEOUT_S) -> DialResult:
    """Ring the number and wait until it's answered (or isn't). Never raises."""
    try:
        await sip_service.create_sip_participant(
            api.CreateSIPParticipantRequest(
                room_name=room,
                sip_trunk_id=call.trunk_id,
                sip_call_to=call.phone,
                participant_identity=call.identity,
                participant_name=call.phone,
                wait_until_answered=True,
                ringing_timeout=timedelta(seconds=ring_timeout_s),
                max_call_duration=timedelta(seconds=MAX_CALL_S),
            ),
            timeout=ring_timeout_s + 15,
        )
    except asyncio.CancelledError:
        raise
    except asyncio.TimeoutError:
        return DialResult("no_answer", None, "No answer")
    except Exception as e:
        code, text = sip_error(e)
        logger.info("outbound dial failed", extra={"sip_status_code": code, "sip_status": text})
        return DialResult(status_for(code), code, text)
    return DialResult("answered", 200, "OK")


async def report_attempt(
    base_url: str,
    attempt_id: int,
    status: str,
    *,
    api_key: str,
    api_secret: str,
    sip_status_code: int | None = None,
    sip_status: str = "",
    error: str = "",
    timeout_s: float = 3.0,
    tries: int = 3,
    retry_delay_s: float = 0.5,
) -> dict | None:
    """Tell the console how the dial is going; returns its answer ({"status", "changed"}). Retries network errors
    and 5xx a few times. Never raises; None when the console couldn't be told (it gives up a dial it hears
    nothing about after a while, and the room ending settles an answered call)."""
    if not base_url:
        return None
    body = {"status": status, "sip_status_code": sip_status_code, "sip_status": sip_status, "error": error}
    for attempt in range(tries):
        if attempt:
            await asyncio.sleep(retry_delay_s * attempt)
        try:
            token = runtime_token(api_key, api_secret)
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=timeout_s)) as http:
                async with http.post(
                    f"{base_url}/api/runtime/attempts/{attempt_id}",
                    json=body,
                    headers={"Authorization": f"Bearer {token}"},
                ) as resp:
                    if resp.status == 200:
                        answer = await resp.json(content_type=None)
                        return answer if isinstance(answer, dict) else {}
                    logger.warning("console rejected the attempt report", extra={"status": resp.status})
                    if resp.status < 500:
                        return None
        except Exception as e:
            logger.warning("could not report the outbound attempt", extra={"error": repr(e)})
    return None
