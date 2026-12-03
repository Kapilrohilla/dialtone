"""Phone-number helpers shared by calls and runtime (no model imports, so no import cycles)."""

import re


def digits(value) -> str:
    """Digits only; leading zeros are trunk/international prefixes ("0", "00"), not part of the number."""
    return re.sub(r"\D", "", str(value or "")).lstrip("0")


def same_number(a, b) -> bool:
    """Digits-only match; the Indian country code "91" is optional on either side."""
    a, b = digits(a), digits(b)
    if not a or not b:
        return False
    return a == b or a == "91" + b or b == "91" + a


def e164(value) -> str | None:
    """The number in E.164 form ("+919820145567"), or None when it isn't a phone number. Numbers without a
    country code are Indian: 10 digits, or 11 with the trunk prefix 0 ("080 4718 2200")."""
    text = str(value or "").strip()
    if not text or not re.fullmatch(r"\+?[0-9\s().-]+", text):
        return None
    raw = re.sub(r"[^0-9]", "", text)
    if text.startswith("+"):
        number = raw
    elif text.startswith("00"):
        number = raw[2:]
    elif len(raw) == 10 and raw[0] != "0":
        number = "91" + raw
    elif len(raw) == 11 and raw[0] == "0":
        number = "91" + raw[1:]
    elif len(raw) == 12 and raw.startswith("91"):
        number = raw
    else:
        return None
    if not 8 <= len(number) <= 15 or number[0] == "0":
        return None
    if number.startswith("91") and len(number) != 12:
        return None  # Indian numbers are 10 digits after the country code
    return "+" + number


def strip_nul(value):
    """Remove NUL characters from every string (keys too), recursively; Postgres text/jsonb rejects them."""
    if isinstance(value, str):
        return value.replace("\x00", "")
    if isinstance(value, dict):
        return {strip_nul(k): strip_nul(v) for k, v in value.items()}
    if isinstance(value, list):
        return [strip_nul(v) for v in value]
    return value
