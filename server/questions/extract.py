"""Finding caller questions in one finished call: the transcript and what the agent was set up to know (script,
knowledge, workflow from its version snapshot) go to Gemini, which returns each question the caller asked, the
agent's reply and a verdict. Only what holds up against the transcript is kept.
"""
import json
from dataclasses import dataclass

from audits import build as build_mod

from .models import QuestionAsk

MAX_QUESTIONS = 15
MAX_TEXT = 300
MAX_REPLY = 600
MAX_CATEGORY = 60

SYSTEM = """You read phone calls between an AI voice agent and a caller in India (Hindi, Hinglish and English).
Find the questions the CALLER asked: real requests for information (price, policy, documents, timing, location,
process, eligibility...). Ignore greetings, "hello?", "can you hear me?", small talk, and questions the agent asked.

For each question give:
- "line": the transcript line number of the caller line with the question.
- "question": the question as the caller asked it, cleaned of fillers (keep the caller's language), at most 200
  characters.
- "question_en": the same question as one short, standalone, plain-English question that a FAQ could list, without
  the caller's personal details (names, numbers, places that identify them). Two callers asking the same thing in
  different words or languages must get the same "question_en" as far as possible.
- "category": a short topic in English, 1 to 3 words, such as "Pricing and payment", "Documents", "Timing",
  "Location", "Eligibility", "Booking".
- "agent_reply": the agent's reply to it, copied from the transcript (shortened if long).
- "verdict": how the agent handled it, judged against the agent setup (script, knowledge, workflow):
  "answered" = a correct answer the setup supports;
  "not_covered" = the agent said it doesn't know, offered a callback, deflected or ignored the question;
  "guessed" = the agent gave a specific answer the setup does not support (it may be made up);
  "partial" = the setup covers part of it and the agent answered only that part.

Return {"questions": []} when the caller asked nothing. Write question_en and category in English."""

RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "line": {"type": "integer"},
                    "question": {"type": "string"},
                    "question_en": {"type": "string"},
                    "category": {"type": "string"},
                    "agent_reply": {"type": "string"},
                    "verdict": {"type": "string", "enum": list(QuestionAsk.VERDICTS)},
                },
                "required": ["line", "question", "question_en", "category", "agent_reply", "verdict"],
            },
        },
    },
    "required": ["questions"],
}


@dataclass
class Found:
    line: int
    text: str
    text_en: str
    category: str
    agent_reply: str
    verdict: str
    at_s: float | None


def _clip(v, n) -> str:
    return " ".join(v.split())[:n] if isinstance(v, str) else ""


def script_text(version) -> str:
    """The agent's script from its version snapshot: a list of {"title", "body_rendered"} sections."""
    snap = version.snapshot if version is not None and isinstance(version.snapshot, dict) else {}
    script = snap.get("script")
    if isinstance(script, str):
        return script[:build_mod.MAX_SCRIPT_CHARS]
    parts = []
    for s in script if isinstance(script, list) else []:
        if isinstance(s, dict):
            title = s.get("title") if isinstance(s.get("title"), str) else ""
            body = s.get("body_rendered") if isinstance(s.get("body_rendered"), str) else s.get("body")
            parts.append(f"## {title}\n{body if isinstance(body, str) else ''}".strip())
    return "\n\n".join(parts)[:build_mod.MAX_SCRIPT_CHARS]


def setup_of(workflow: dict, version) -> dict:
    """What the agent was set up to know: script, knowledge and workflow steps."""
    setup = {k: v for k, v in workflow.items() if k in ("agent", "language", "knowledge", "steps")}
    setup["script"] = script_text(version)
    return setup


def prompt_for(inp: build_mod.AuditInput, version=None) -> str:
    transcript = []
    for ln in inp.lines:
        if inp.omitted and ln.i == inp.omitted[0] + inp.omitted[1]:
            transcript.append({"note": f"{inp.omitted[1]} lines from the middle of the call are left out"})
        transcript.append({"line": ln.i, "speaker": ln.speaker, "text": ln.text})
    data = {"agent_setup": setup_of(inp.workflow, version), "transcript": transcript}
    return "Find the caller's questions in this call.\n\n" + json.dumps(data, ensure_ascii=False, indent=1)


def parse(data: dict, inp: build_mod.AuditInput) -> list[Found]:
    """The questions that hold up: on a caller line of this transcript, with text and a known verdict."""
    lines = {ln.i: ln for ln in inp.lines}
    out: list[Found] = []
    seen = set()
    for q in data.get("questions") if isinstance(data.get("questions"), list) else []:
        if not isinstance(q, dict):
            continue
        n = q.get("line")
        ln = lines.get(n) if isinstance(n, int) and not isinstance(n, bool) else None
        text, text_en = _clip(q.get("question"), MAX_TEXT), _clip(q.get("question_en"), MAX_TEXT)
        verdict = q.get("verdict")
        if ln is None or ln.speaker != "caller" or not text or not text_en or verdict not in QuestionAsk.VERDICTS:
            continue
        key = (ln.i, text_en.lower())
        if key in seen:
            continue
        seen.add(key)
        reply = _clip(q.get("agent_reply"), MAX_REPLY)
        if not reply:
            nxt = next((x for x in inp.lines if x.i > ln.i and x.speaker == "agent"), None)
            reply = _clip(nxt.text, MAX_REPLY) if nxt else ""
        out.append(Found(ln.i, text, text_en, _clip(q.get("category"), MAX_CATEGORY), reply, verdict, ln.at_s))
        if len(out) >= MAX_QUESTIONS:
            break
    return out
