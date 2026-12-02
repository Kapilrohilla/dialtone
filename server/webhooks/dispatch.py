"""Sending webhook events: one Delivery row per subscribed endpoint, then up to three tries on a background
thread (the server has no worker queue). Every attempt is logged on the delivery; a failure never affects the call.

Each request: `POST <endpoint url>`, JSON body, headers `X-Event`, `X-Delivery` (the delivery id; a resend gets a
new one) and `X-Signature: sha256=<hex>`, the HMAC-SHA256 of the raw body with the endpoint's secret.
"""
import hashlib
import hmac
import json
import logging
import threading
import time
import urllib.error
import urllib.request

from django.core.serializers.json import DjangoJSONEncoder
from django.db import close_old_connections, transaction
from django.db.models import F
from django.utils import timezone

from .models import TEST, Delivery, Endpoint

logger = logging.getLogger(__name__)

TIMEOUT_S = 10
RETRY_DELAYS_S = (0, 5, 30)
RESPONSE_KEEP = 2000  # characters of each response body kept in the log


def sign(secret: str, body: bytes) -> str:
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def body_of(payload: dict) -> bytes:
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()


def _plain(payload: dict) -> dict:
    """Dates and decimals as the JSON strings they're sent as, so the stored payload is the body."""
    return json.loads(json.dumps(payload, cls=DjangoJSONEncoder))


def emit(workspace_id: int, event: str, payload: dict, call_id: int | None = None) -> list[int]:
    """Log and send `event` to every active endpoint of the workspace subscribed to it. The ids of the new deliveries.
    Sending starts once the current transaction commits."""
    data = _plain(payload)
    ids = []
    for ep in Endpoint.objects.filter(workspace_id=workspace_id, is_active=True):
        if event in (ep.events or []):
            ids.append(Delivery.objects.create(workspace_id=workspace_id, endpoint=ep, event=event, call_id=call_id,
                                               url=ep.url, payload=data).pk)
    for pk in ids:
        transaction.on_commit(lambda pk=pk: start(pk))
    return ids


def send_test(endpoint: Endpoint) -> Delivery:
    """A `webhook.test` event to this endpoint, paused or not."""
    payload = _plain({"event": TEST, "endpoint": {"id": endpoint.pk, "url": endpoint.url},
                      "message": "A test event from Dialtone. If you can read this, the endpoint works.",
                      "at": timezone.now()})
    d = Delivery.objects.create(workspace_id=endpoint.workspace_id, endpoint=endpoint, event=TEST, url=endpoint.url,
                                payload=payload)
    transaction.on_commit(lambda: start(d.pk))
    return d


def resend(original: Delivery) -> Delivery:
    """The same body again, as a new delivery to the endpoint's current URL and secret."""
    ep = original.endpoint
    d = Delivery.objects.create(workspace_id=original.workspace_id, endpoint=ep, event=original.event,
                                call_id=original.call_id, url=ep.url, payload=original.payload, resend_of=original)
    transaction.on_commit(lambda: start(d.pk))
    return d


def start(delivery_id: int) -> None:
    """Runs the delivery on a background thread. Tests replace this to run `run` inline."""
    threading.Thread(target=_thread_main, args=(delivery_id,), daemon=True, name=f"webhook-{delivery_id}").start()


def _thread_main(delivery_id: int) -> None:
    close_old_connections()
    try:
        run(delivery_id)
    except Exception:
        logger.exception("webhook: delivery %s crashed", delivery_id)
    finally:
        close_old_connections()


def _post(url: str, headers: dict, body: bytes) -> tuple[int | None, str, str]:
    """(HTTP status or None, response text, error). Never raises."""
    try:
        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:  # noqa: S310 (admin-set URL)
            return resp.status, resp.read(RESPONSE_KEEP).decode("utf-8", "replace"), ""
    except urllib.error.HTTPError as e:
        try:
            text = e.read(RESPONSE_KEEP).decode("utf-8", "replace")
        except Exception:  # noqa: BLE001
            text = ""
        return e.code, text, f"HTTP {e.code} {e.reason}"
    except TimeoutError:
        return None, "", "Timed out"
    except (urllib.error.URLError, OSError, ValueError) as e:
        reason = getattr(e, "reason", e)
        return None, "", ("Timed out" if "timed out" in str(reason) else str(reason))[:300]


def run(delivery_id: int) -> None:
    """Try until a 2xx or the retries run out, logging each attempt."""
    d = Delivery.objects.select_related("endpoint").filter(pk=delivery_id).first()
    if d is None or d.status not in (Delivery.PENDING, Delivery.RETRYING):
        return
    ep = d.endpoint
    body = body_of(d.payload)
    headers = {"Content-Type": "application/json", "User-Agent": "dialtone-webhooks", "X-Event": d.event,
               "X-Delivery": str(d.pk), "X-Signature": sign(ep.secret, body)}
    total_ms = 0
    for n, delay in enumerate(RETRY_DELAYS_S, start=1):
        if delay:
            time.sleep(delay)
        at = timezone.now()
        began = time.monotonic()
        code, text, error = _post(d.url, headers, body)
        ms = int((time.monotonic() - began) * 1000)
        total_ms += ms
        ok = code is not None and 200 <= code < 300
        d.attempts = [*d.attempts, {"n": n, "at": at.isoformat(), "status_code": code, "duration_ms": ms,
                                    "error": "" if ok else (error or f"HTTP {code}"), "response": text}]
        d.response_status, d.duration_ms = code, total_ms
        last = n == len(RETRY_DELAYS_S)
        d.status = Delivery.DELIVERED if ok else (Delivery.FAILED if last else Delivery.RETRYING)
        if ok or last:
            d.finished_at = timezone.now()
        d.save(update_fields=["attempts", "response_status", "duration_ms", "status", "finished_at"])
        if ok:
            Endpoint.objects.filter(pk=ep.pk).update(consecutive_failures=0, last_error="")
            return
        logger.warning("webhook: %s to %s failed (attempt %d): %s", d.event, d.url, n, error or code)
    Endpoint.objects.filter(pk=ep.pk).update(consecutive_failures=F("consecutive_failures") + 1,
                                             last_error=(d.attempts[-1]["error"] or "")[:300])
    logger.error("webhook: gave up on %s to %s", d.event, d.url)
