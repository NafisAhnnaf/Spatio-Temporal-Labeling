"""NeonDB (Postgres) async connection pool."""

from __future__ import annotations

import asyncpg

from config import (
    DATABASE_URL,
    DB_COMMAND_TIMEOUT,
    DB_POOL_MAX,
    DB_POOL_MIN,
)

_pool: asyncpg.Pool | None = None


async def get_pool() -> asyncpg.Pool:
    global _pool
    if _pool is None:
        if not DATABASE_URL:
            raise RuntimeError("DATABASE_URL is not set")
        _pool = await asyncpg.create_pool(
            DATABASE_URL,
            min_size=DB_POOL_MIN,
            max_size=DB_POOL_MAX,
            command_timeout=DB_COMMAND_TIMEOUT,
        )
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool:
        await _pool.close()
        _pool = None
