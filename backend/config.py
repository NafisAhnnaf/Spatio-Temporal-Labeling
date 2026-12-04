"""Environment-backed application settings.

One module owns configuration so that limits are not scattered across
``main.py``, ``auth.py`` and ``database.py``. Values are read once at import
time; restart the process to apply changes.
"""

from __future__ import annotations

import os

from dotenv import load_dotenv

load_dotenv()


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except ValueError:
        return default


def _csv(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


ENV = os.getenv("ENV", "development").strip().lower()
IS_PRODUCTION = ENV == "production"

DATABASE_URL = os.getenv("DATABASE_URL")

# Auth / sessions
SESSION_HOURS = _int("SESSION_HOURS", 12)
LOGIN_MAX_ATTEMPTS = _int("LOGIN_MAX_ATTEMPTS", 5)
LOGIN_WINDOW_MINUTES = _int("LOGIN_WINDOW_MINUTES", 15)
ADMIN_EMAILS = {email.lower() for email in _csv("ADMIN_EMAILS")}

# Batch lifecycle
LOCK_HOURS = _int("LOCK_HOURS", 4)
MAX_REBOOKS = _int("MAX_REBOOKS", 3)

# Uploads
MAX_UPLOAD_BYTES = _int("MAX_UPLOAD_BYTES", 5 * 1024 * 1024)

# CORS. In development the Next.js dev server is the default. In production
# the operator must set CORS_ORIGINS explicitly; an empty list is safer than
# silently allowing every origin.
_DEFAULT_ORIGINS = "" if IS_PRODUCTION else "http://localhost:3000"
CORS_ORIGINS = _csv("CORS_ORIGINS", _DEFAULT_ORIGINS)
if IS_PRODUCTION and not CORS_ORIGINS:
    raise RuntimeError("CORS_ORIGINS must be set when ENV=production")

# Database pool
DB_POOL_MIN = _int("DB_POOL_MIN", 1)
DB_POOL_MAX = _int("DB_POOL_MAX", 10)
DB_COMMAND_TIMEOUT = _float("DB_COMMAND_TIMEOUT", 30.0)

# Annotation limits
TIMELINE_MIN = 0.0
TIMELINE_MAX = 100.0
MIN_SPAN_WIDTH = 0.1
MAX_STEM_CHARS = 100_000
