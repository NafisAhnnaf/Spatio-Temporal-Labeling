"""
Auth helpers: password hashing, session management, CSRF tokens, current-user dependency.
"""
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
from fastapi import HTTPException, Request, Response
from fastapi.security import APIKeyCookie

from config import (
    IS_PRODUCTION,
    LOGIN_MAX_ATTEMPTS,
    LOGIN_WINDOW_MINUTES,
    SESSION_HOURS,
)
from database import get_pool

_BCRYPT_IDENT = b"2b"

SESSION_COOKIE = "session_token"
CSRF_COOKIE = "csrf_token"


# ---------------------------------------------------------------------------
# Password helpers
# ---------------------------------------------------------------------------

def hash_password(password: str) -> str:
    if isinstance(password, str):
        password = password.encode("utf-8")
    return bcrypt.hashpw(password, bcrypt.gensalt(prefix=_BCRYPT_IDENT)).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    if isinstance(password, str):
        password = password.encode("utf-8")
    if isinstance(password_hash, str):
        password_hash = password_hash.encode("utf-8")
    try:
        return bcrypt.checkpw(password, password_hash)
    except (ValueError, TypeError):
        return False


# ---------------------------------------------------------------------------
# CSRF helpers
# ---------------------------------------------------------------------------

def generate_csrf() -> str:
    return secrets.token_urlsafe(32)


# ---------------------------------------------------------------------------
# Login throttling
# ---------------------------------------------------------------------------
#
# This is intentionally in-memory: it protects a single process from trivial
# password guessing without adding a Redis dependency. If the API is scaled to
# multiple workers, move this to the database or a shared cache.

_LOGIN_ATTEMPTS: dict[tuple[str, str], list[float]] = {}
_LOGIN_WINDOW_SECONDS = LOGIN_WINDOW_MINUTES * 60


def _attempt_key(ip: str, email: str) -> tuple[str, str]:
    return (ip or "unknown", (email or "").strip().lower())


def _prune_attempts(key: tuple[str, str], now: float) -> list[float]:
    attempts = [ts for ts in _LOGIN_ATTEMPTS.get(key, []) if now - ts < _LOGIN_WINDOW_SECONDS]
    if attempts:
        _LOGIN_ATTEMPTS[key] = attempts
    else:
        _LOGIN_ATTEMPTS.pop(key, None)
    return attempts


def check_login_allowed(ip: str, email: str) -> tuple[bool, int]:
    """Return ``(allowed, retry_after_seconds)`` for a login attempt."""

    now = time.monotonic()
    attempts = _prune_attempts(_attempt_key(ip, email), now)
    if len(attempts) < LOGIN_MAX_ATTEMPTS:
        return True, 0
    retry_after = max(1, int(_LOGIN_WINDOW_SECONDS - (now - attempts[0])))
    return False, retry_after


def record_login_failure(ip: str, email: str) -> None:
    now = time.monotonic()
    key = _attempt_key(ip, email)
    attempts = _prune_attempts(key, now)
    attempts.append(now)
    _LOGIN_ATTEMPTS[key] = attempts


def clear_login_failures(ip: str, email: str) -> None:
    _LOGIN_ATTEMPTS.pop(_attempt_key(ip, email), None)


# In-memory session cache: token -> (user_dict, session_dict, expire_monotonic)
_SESSION_CACHE: dict[str, tuple[dict, dict, float]] = {}
_CACHE_TTL_SECONDS = 60.0


def invalidate_session_cache(token: Optional[str] = None, user_id: Optional[int] = None) -> None:
    """Invalidate session cache on logout or user role updates."""
    if token and token in _SESSION_CACHE:
        _SESSION_CACHE.pop(token, None)
    elif user_id:
        to_del = [t for t, (u, s, exp) in _SESSION_CACHE.items() if u["id"] == user_id]
        for t in to_del:
            _SESSION_CACHE.pop(t, None)


# ---------------------------------------------------------------------------
# Session helpers
# ---------------------------------------------------------------------------

async def create_session(user_id: int) -> tuple[str, str, datetime]:
    """Create a new session. Returns (token, csrf_token, expires_at)."""
    pool = await get_pool()
    token = secrets.token_urlsafe(48)
    csrf_token = generate_csrf()
    expires_at = datetime.now(timezone.utc) + timedelta(hours=SESSION_HOURS)
    # Opportunistic cleanup keeps the sessions table from growing forever.
    await pool.execute("DELETE FROM auth_sessions WHERE expires_at <= now()")
    await pool.execute(
        "INSERT INTO auth_sessions (user_id, token, csrf_token, expires_at) VALUES ($1, $2, $3, $4)",
        user_id, token, csrf_token, expires_at
    )
    return token, csrf_token, expires_at


async def get_session_and_user(token: str) -> Optional[tuple[dict, dict]]:
    """Single-query JOIN to fetch session and user, backed by an in-memory cache."""
    if not token:
        return None
    now_mono = time.monotonic()
    cached = _SESSION_CACHE.get(token)
    if cached:
        user_data, session_data, exp = cached
        if exp > now_mono:
            return user_data, session_data
        _SESSION_CACHE.pop(token, None)

    pool = await get_pool()
    row = await pool.fetchrow(
        """
        SELECT s.id AS session_id, s.token, s.csrf_token, s.expires_at, s.user_id,
               u.id AS user_id, u.email, u.username, COALESCE(u.role, 'annotator') AS role, u.created_at AS user_created_at
        FROM auth_sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token = $1 AND s.expires_at > now()
        """,
        token
    )
    if not row:
        return None
    session_data = {
        "id": row["session_id"],
        "token": row["token"],
        "csrf_token": row["csrf_token"],
        "expires_at": row["expires_at"],
        "user_id": row["user_id"],
    }
    user_data = {
        "id": row["user_id"],
        "email": row["email"],
        "username": row["username"],
        "role": row["role"],
        "created_at": row["user_created_at"],
    }
    _SESSION_CACHE[token] = (user_data, session_data, now_mono + _CACHE_TTL_SECONDS)
    return user_data, session_data


async def get_session(token: str) -> Optional[dict]:
    res = await get_session_and_user(token)
    return res[1] if res else None


async def delete_session(token: str) -> None:
    invalidate_session_cache(token=token)
    pool = await get_pool()
    await pool.execute("DELETE FROM auth_sessions WHERE token = $1", token)


async def get_user_by_id(user_id: int) -> Optional[dict]:
    pool = await get_pool()
    row = await pool.fetchrow(
        "SELECT id, email, username, COALESCE(role, 'annotator') as role, created_at FROM users WHERE id = $1",
        user_id
    )
    return dict(row) if row else None


# ---------------------------------------------------------------------------
# FastAPI dependencies
# ---------------------------------------------------------------------------

cookie_scheme = APIKeyCookie(name=SESSION_COOKIE, auto_error=False)


async def get_current_user(
    request: Request,
    token: Optional[str] = None,
) -> dict:
    """Return current user dict or raise 401 using single JOIN / cache."""
    raw_token = token or await cookie_scheme(request)
    if not raw_token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    res = await get_session_and_user(raw_token)
    if not res:
        raise HTTPException(status_code=401, detail="Session expired or invalid")
    user, session = res
    request.state.user = user
    request.state.session = session
    return user


async def require_reviewer(
    request: Request,
) -> dict:
    """Return current user if they have reviewer or admin role, else raise 403."""
    user = await get_current_user(request)
    if user.get("role") not in ("reviewer", "admin"):
        raise HTTPException(status_code=403, detail="Reviewer or admin role required")
    return user


async def require_admin(
    request: Request,
) -> dict:
    """Return current user if they have admin role, else raise 403."""
    user = await get_current_user(request)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin role required")
    return user


async def get_current_user_optional(request: Request) -> Optional[dict]:
    """Return user dict or None (no auth required)."""
    raw_token = await cookie_scheme(request)
    if not raw_token:
        return None
    res = await get_session_and_user(raw_token)
    if not res:
        return None
    user, session = res
    request.state.user = user
    request.state.session = session
    return user


def set_session_cookies(response: Response, token: str, csrf_token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        httponly=True,
        secure=IS_PRODUCTION,
        samesite="lax",
        max_age=SESSION_HOURS * 3600,
        path="/",
    )
    response.set_cookie(
        CSRF_COOKIE,
        csrf_token,
        httponly=False,
        secure=IS_PRODUCTION,
        samesite="lax",
        max_age=SESSION_HOURS * 3600,
        path="/",
    )


def clear_session_cookies(response: Response) -> None:
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.delete_cookie(CSRF_COOKIE, path="/")


def validate_csrf(request: Request) -> None:
    """Raise 403 if CSRF token from header doesn't match session csrf_token."""
    csrf_header = request.headers.get("X-CSRF-Token", "")
    session = getattr(request.state, "session", None)
    if not session:
        raise HTTPException(status_code=401, detail="Not authenticated")
    if not csrf_header or csrf_header != session["csrf_token"]:
        raise HTTPException(status_code=403, detail="CSRF token missing or invalid")
