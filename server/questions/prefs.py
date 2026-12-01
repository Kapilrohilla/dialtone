"""Workspace settings of caller questions (Settings → Caller questions), stored in Workspace.question_settings.

Missing or invalid keys fall back to the defaults, so a stored value never breaks counting.
"""
from .models import QuestionAsk

CALLERS, ASKS = "callers", "asks"
STRICT, BALANCED, LOOSE = "strict", "balanced", "loose"
GAP_TYPES = [QuestionAsk.NOT_COVERED, QuestionAsk.GUESSED, QuestionAsk.PARTIAL]
WINDOWS = (7, 14, 30, 60, 90)
MIN_CALLS = (0, 15, 30, 60)
# Cosine similarity a question needs to join a group, per strictness (gemini-embedding-001, unit vectors).
CUTOFFS = {STRICT: 0.92, BALANCED: 0.87, LOOSE: 0.82}

DEFAULTS = {
    "threshold": 3,
    "count": CALLERS,
    "window_days": 30,
    "strictness": BALANCED,
    "gaps": list(GAP_TYPES),
    "min_call_s": 30,
    "draft_answers": True,
    "notify_sidebar": True,
    "notify_email": False,
}


def _ok(key, v) -> bool:
    if key == "threshold":
        return isinstance(v, int) and not isinstance(v, bool) and 1 <= v <= 100
    if key == "count":
        return v in (CALLERS, ASKS)
    if key == "window_days":
        return v in WINDOWS
    if key == "strictness":
        return v in CUTOFFS
    if key == "gaps":
        return isinstance(v, list) and bool(v) and all(g in GAP_TYPES for g in v)
    if key == "min_call_s":
        return v in MIN_CALLS
    if key in ("draft_answers", "notify_sidebar", "notify_email"):
        return isinstance(v, bool)
    return False


def for_workspace(ws) -> dict:
    stored = ws.question_settings if isinstance(getattr(ws, "question_settings", None), dict) else {}
    out = dict(DEFAULTS)
    for k in DEFAULTS:
        if k in stored and _ok(k, stored[k]):
            out[k] = list(dict.fromkeys(stored[k])) if k == "gaps" else stored[k]
    return out


def validate(data) -> tuple[dict, dict]:
    """(clean changes, {key: error}) from request data; unknown keys are errors."""
    changes, errors = {}, {}
    if not isinstance(data, dict):
        return {}, {"detail": "Send an object."}
    for k, v in data.items():
        if k not in DEFAULTS:
            errors[k] = "Unknown setting."
        elif not _ok(k, v):
            errors[k] = _message(k)
        else:
            changes[k] = list(dict.fromkeys(v)) if k == "gaps" else v
    return changes, errors


def _message(key) -> str:
    return {
        "threshold": "Pick a number from 1 to 100.",
        "count": f'Pick "{CALLERS}" or "{ASKS}".',
        "window_days": "Pick one of " + ", ".join(map(str, WINDOWS)) + " days.",
        "strictness": "Pick strict, balanced or loose.",
        "gaps": "Pick at least one of " + ", ".join(GAP_TYPES) + ".",
        "min_call_s": "Pick one of " + ", ".join(map(str, MIN_CALLS)) + " seconds.",
    }.get(key, "Must be true or false.")
