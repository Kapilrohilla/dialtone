"""Which AI models a workspace may pick for each job (Settings → AI models, KAP-47).

The .env value of each purpose stays the default; a workspace choice (Workspace.ai_models) overrides it from the
next call or run. Only models listed here can be chosen, and only while the API key they need is set.

Phase 1 covers the server-side jobs (audits and fixes, Suggest with AI, Test chat). Live-call models (live voice,
voice LLM, STT, TTS, mood) still come from .env only.
"""
from dataclasses import dataclass

from django.conf import settings

GOOGLE = "google"
PROVIDER_LABELS = {GOOGLE: "Google"}
# The settings attribute (and .env name) holding each provider's API key. Phase 2 adds OpenAI, Sarvam, ElevenLabs.
PROVIDER_KEYS = {GOOGLE: "GOOGLE_API_KEY"}


@dataclass(frozen=True)
class Model:
    id: str
    provider: str

    @property
    def key_env(self) -> str:
        return PROVIDER_KEYS[self.provider]


@dataclass(frozen=True)
class Purpose:
    key: str
    label: str
    description: str
    group: str
    setting: str  # settings attribute with the .env default
    models: tuple[str, ...]


MODELS = {m.id: m for m in (
    Model("gemini-3.6-flash", GOOGLE),
    Model("gemini-3.6-pro", GOOGLE),
    Model("gemini-flash-lite-latest", GOOGLE),
)}

AUDIT, SUGGEST, SIM, QUESTIONS = "audit", "suggest", "sim", "questions"
ANALYSIS = "analysis"
GEMINI_TEXT = ("gemini-3.6-flash", "gemini-3.6-pro", "gemini-flash-lite-latest")

PURPOSES = {p.key: p for p in (
    Purpose(AUDIT, "Call audits and fixes", "Scores finished calls and suggests fixes for the problems found.",
            ANALYSIS, "AUDIT_LLM_MODEL", GEMINI_TEXT),
    Purpose(SUGGEST, "Suggest with AI", "Workflow builder suggestions for caller answers and expressions.",
            ANALYSIS, "SUGGEST_LLM_MODEL", GEMINI_TEXT),
    Purpose(QUESTIONS, "Caller questions", "Finds the questions callers asked that the agent couldn't answer.",
            ANALYSIS, "QUESTION_LLM_MODEL", GEMINI_TEXT),
    Purpose(SIM, "Test chat", "Text simulator for trying an agent or workflow before publishing.",
            ANALYSIS, "SIM_LLM_MODEL", GEMINI_TEXT),
)}


def default_for(purpose: str) -> str:
    """The .env default of a purpose."""
    return getattr(settings, PURPOSES[purpose].setting)


def key_set(model_id: str) -> bool:
    model = MODELS.get(model_id)
    return model is not None and bool(getattr(settings, model.key_env, ""))


def allowed(purpose: str, model_id) -> bool:
    """Whether a workspace may use this model for this purpose right now (listed and its key is set)."""
    p = PURPOSES.get(purpose)
    return p is not None and isinstance(model_id, str) and model_id in p.models and key_set(model_id)
