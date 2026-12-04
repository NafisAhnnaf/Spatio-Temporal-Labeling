"""Minimal, idempotent migration runner for the Postgres/Neon database.

Usage
-----
    backend/.venv/bin/python migrate.py            # apply pending migrations
    backend/.venv/bin/python migrate.py --status   # show applied/pending
    backend/.venv/bin/python migrate.py --baseline # mark 001..006 applied

The runner stores applied versions in ``schema_migrations``. ``schema.sql`` is
treated as migration ``001``. The duplicate ``004_fix_schema_and_orphans.py``
is ignored; only ``.sql`` files are executed.

Existing deployments created these migrations by hand before the runner
existed. On first run, if the core tables already exist, the runner baselines
everything before ``007_integrity`` so only the new migration is applied.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from pathlib import Path

import asyncpg
from dotenv import load_dotenv

MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"
BASELINE_BEFORE = "007_integrity"


def discover() -> list[tuple[str, Path]]:
    """Return ``(version, path)`` pairs in execution order."""

    entries: list[tuple[str, Path]] = []

    schema = MIGRATIONS_DIR / "schema.sql"
    if schema.exists():
        entries.append(("001_schema", schema))

    for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
        if path.name == "schema.sql":
            continue
        entries.append((path.stem, path))

    return entries


async def ensure_table(conn: asyncpg.Connection) -> None:
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version    TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )


async def applied_versions(conn: asyncpg.Connection) -> set[str]:
    rows = await conn.fetch("SELECT version FROM schema_migrations")
    return {row["version"] for row in rows}


async def baseline(conn: asyncpg.Connection, versions: list[str]) -> None:
    for version in versions:
        await conn.execute(
            "INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING",
            version,
        )


async def run(database_url: str, status_only: bool, force_baseline: bool) -> int:
    conn = await asyncpg.connect(database_url)
    try:
        await ensure_table(conn)
        entries = discover()
        applied = await applied_versions(conn)

        if force_baseline or not applied:
            has_legacy_schema = await conn.fetchval(
                "SELECT to_regclass('public.annotation_sessions') IS NOT NULL"
            )
            if has_legacy_schema and (force_baseline or not applied):
                # String comparison is safe because versions are zero-padded.
                baseline_versions = [
                    version for version, _ in entries if version < BASELINE_BEFORE
                ]
                if baseline_versions:
                    await baseline(conn, baseline_versions)
                    applied = await applied_versions(conn)
                    print(
                        "Baseline: marked "
                        f"{len(baseline_versions)} existing migrations as applied"
                    )

        pending = [(version, path) for version, path in entries if version not in applied]

        if status_only:
            print(f"Applied: {len(applied)}")
            for version, path in entries:
                mark = "applied" if version in applied else "PENDING"
                print(f"  [{mark}] {version}  ({path.name})")
            return 0

        if not pending:
            print("No pending migrations.")
            return 0

        for version, path in pending:
            sql = path.read_text(encoding="utf-8")
            print(f"Applying {version} ({path.name}) ...", end=" ", flush=True)
            try:
                async with conn.transaction():
                    await conn.execute(sql)
                    await conn.execute(
                        "INSERT INTO schema_migrations (version) VALUES ($1)",
                        version,
                    )
            except Exception:
                print("FAILED")
                raise
            print("ok")

        print(f"Applied {len(pending)} migration(s).")
        return 0
    finally:
        await conn.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Apply database migrations")
    parser.add_argument("--status", action="store_true", help="list migrations and exit")
    parser.add_argument(
        "--baseline",
        action="store_true",
        help="mark migrations before 007 as applied without running them",
    )
    args = parser.parse_args()

    load_dotenv(Path(__file__).resolve().parent / ".env")
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2

    return asyncio.run(run(database_url, args.status, args.baseline))


if __name__ == "__main__":
    raise SystemExit(main())
