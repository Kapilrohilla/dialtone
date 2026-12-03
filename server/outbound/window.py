"""The hours outbound calls may be placed: 09:00 to 21:00 India time by default (TRAI rules for commercial
calls). OUTBOUND_CALLING_START / OUTBOUND_CALLING_END (whole hours, IST) can only narrow it."""

from zoneinfo import ZoneInfo

from django.conf import settings
from django.utils import timezone

IST = ZoneInfo("Asia/Kolkata")
EARLIEST, LATEST = 9, 21


def hours() -> tuple[int, int]:
    start = max(EARLIEST, min(LATEST, int(settings.OUTBOUND_CALLING_START)))
    end = max(start, min(LATEST, int(settings.OUTBOUND_CALLING_END)))
    return start, end


def in_calling_hours(now=None) -> bool:
    start, end = hours()
    local = timezone.localtime(now or timezone.now(), IST)
    return start <= local.hour < end


def window_label() -> str:
    start, end = hours()
    return f"between {start:02d}:00 and {end:02d}:00 India time"
