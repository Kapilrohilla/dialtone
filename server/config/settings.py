"""Django settings for the calls dashboard.

The dashboard listens on the VM's localhost only and is reached with `make tunnel`
(plain HTTP over an SSH tunnel), so HTTPS-only settings are deliberately off.
"""

import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
DEBUG = os.getenv("DJANGO_DEBUG", "false").lower() == "true"
ALLOWED_HOSTS = ["127.0.0.1", "localhost"]

# LiveKit API (live rooms, trunks, rules) and webhook signature verification.
LIVEKIT_URL = os.getenv("LIVEKIT_URL", "ws://127.0.0.1:7880").replace("ws://", "http://").replace("wss://", "https://")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "")
# Where "Transfer to a person" sends a live caller (sip:... or tel:...); empty = transfer not set up.
HANDOFF_SIP_URI = os.getenv("HANDOFF_SIP_URI", "")
# Where Django's old "/" page sends people: the Next.js console.
CONSOLE_URL = os.getenv("CONSOLE_URL", "http://localhost:3000/")
# The agent container's text simulator (agent/simulate.py) behind "Test chat".
# Which voice pipeline the worker runs; decides which voices an agent may pick.
AGENT_PIPELINE = os.getenv("AGENT_PIPELINE", "gemini-live")
AGENT_SIM_URL = os.getenv("AGENT_SIM_URL", "http://127.0.0.1:8790")
# Test chat's default model (the simulator reads the same .env value); Settings → AI models can override it.
SIM_LLM_MODEL = os.getenv("SIM_LLM_MODEL", "") or "gemini-3.6-flash"
# "Voice test" (browser call over WebRTC, no SIP): the worker to dispatch and the LiveKit URL the
# browser connects to. The default works with `make tunnel`, which forwards port 7880.
AGENT_NAME = os.getenv("AGENT_NAME", "phone-agent")
LIVEKIT_PUBLIC_URL = os.getenv("LIVEKIT_PUBLIC_URL", "ws://localhost:7880")
# Outbound calls (KAP-49) are placed only inside this window, in whole hours IST. It can be narrowed, never widened
# past 09:00 to 21:00 (outbound/window.py).
OUTBOUND_CALLING_START = int(os.getenv("OUTBOUND_CALLING_START") or "9")
OUTBOUND_CALLING_END = int(os.getenv("OUTBOUND_CALLING_END") or "21")
# Workflow builder "Suggest with AI": Gemini proposes other caller answers and expressions (workflows/suggest.py).
GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY", "")
SUGGEST_LLM_MODEL = os.getenv("SUGGEST_LLM_MODEL", "gemini-3.6-flash")
SUGGEST_DAILY_LIMIT = int(os.getenv("SUGGEST_DAILY_LIMIT", "20"))  # runs per workspace per day; failed runs don't count
# Call audits: Gemini scores the AI side of finished calls (audits/run.py). Model names get retired (KAP-15), so
# keep it configurable; it falls back to the Suggest with AI model.
AUDIT_LLM_MODEL = os.getenv("AUDIT_LLM_MODEL", "") or SUGGEST_LLM_MODEL
# Caller questions (KAP-48): Gemini finds the questions the agent couldn't answer in each finished call; an embedding
# model groups the same question asked in different words (Hindi, Hinglish, English).
QUESTION_LLM_MODEL = os.getenv("QUESTION_LLM_MODEL", "") or AUDIT_LLM_MODEL
QUESTION_EMBED_MODEL = os.getenv("QUESTION_EMBED_MODEL", "") or "gemini-embedding-001"
QUESTION_MAX_CONCURRENT = int(os.getenv("QUESTION_MAX_CONCURRENT") or "2")
# SUGGEST_LLM_MODEL, AUDIT_LLM_MODEL, QUESTION_LLM_MODEL and SIM_LLM_MODEL are defaults: a workspace may pick another model for each in
# Settings → AI models (aimodels/catalog.py, KAP-47).
AUDIT_MAX_CONCURRENT = int(os.getenv("AUDIT_MAX_CONCURRENT") or "2")  # audits running at once per server process
# Audit fixes (KAP-37): "Suggest fixes" runs per workspace per day (failed runs don't count); what
# "Auto-apply audit fixes to draft" requires of a fix; how many audited calls a version needs before its scores
# are compared with the version before.
AUDIT_FIX_DAILY_LIMIT = int(os.getenv("AUDIT_FIX_DAILY_LIMIT") or "20")
AUDIT_FIX_AUTO_MIN_CONFIDENCE = float(os.getenv("AUDIT_FIX_AUTO_MIN_CONFIDENCE") or "0.8")
AUDIT_FIX_AUTO_MIN_CALLS = int(os.getenv("AUDIT_FIX_AUTO_MIN_CALLS") or "3")
AUDIT_FIX_MIN_CALLS_FOR_SCORES = int(os.getenv("AUDIT_FIX_MIN_CALLS_FOR_SCORES") or "5")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "drf_spectacular",
    "instance",
    "calls",
    "workspaces",
    "voiceagents",
    "knowledge",
    "workflows",
    "runtime",
    "audits",
    "dispositions",
    "questions",
    "webhooks",
    "outbound",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

ASGI_APPLICATION = "config.asgi.application"

# Directory for files the dashboard keeps (call recordings). The database is PostgreSQL.
DB_DIR = Path(os.getenv("DASHBOARD_DB_DIR", "/data"))
# Call recordings: written by the egress service into the same volume, served only by the dashboard.
RECORDINGS_DIR = DB_DIR / "recordings"
# Where the egress service writes RECORDINGS_DIR inside its own container (the agent asks for this path).
EGRESS_RECORDINGS_DIR = "/data/recordings"
# Below this much free disk, new calls are not recorded (the runtime config tells the agent).
RECORDING_MIN_FREE_BYTES = int(os.getenv("RECORDING_MIN_FREE_GB", "2")) * 1024**3

if not os.getenv("POSTGRES_PASSWORD"):
    raise ImproperlyConfigured("POSTGRES_PASSWORD is not set (scripts/init.sh generates it in .env)")
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("POSTGRES_DB", "dashboard"),
        "USER": os.getenv("POSTGRES_USER", "dashboard"),
        "PASSWORD": os.environ["POSTGRES_PASSWORD"],
        "HOST": os.getenv("POSTGRES_HOST", "127.0.0.1"),
        "PORT": os.getenv("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": 60,
        "CONN_HEALTH_CHECKS": True,
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LOGIN_URL = "/admin/login/"

# The console frontend runs on a different local origin in development.
CSRF_TRUSTED_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"]
# Extra origins, comma-separated (the e2e smoke run serves the console on :3100).
CSRF_TRUSTED_ORIGINS += [o.strip() for o in os.getenv("CSRF_EXTRA_TRUSTED_ORIGINS", "").split(",") if o.strip()]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
        "workspaces.permissions.IsMember",
    ],
    "DEFAULT_THROTTLE_RATES": {"login": "10/min", "set_password": "10/min"},
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}

# OpenAPI schema served at /api/schema/ and written to docs/openapi.json
# (python manage.py spectacular --format openapi-json --file ../docs/openapi.json).
SPECTACULAR_SETTINGS = {
    "TITLE": "Dialtone API",
    "DESCRIPTION": "REST API of the Dialtone server: auth, workspace, agents, knowledge, workflows, calls and runtime.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SERVE_PERMISSIONS": ["rest_framework.permissions.AllowAny"],
    "SERVE_AUTHENTICATION": [],
}

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Kolkata"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"  # /app/staticfiles in the container
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"},
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s %(message)s"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": "INFO"},
}
