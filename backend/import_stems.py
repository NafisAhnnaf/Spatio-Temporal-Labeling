"""Idempotently import every CSV in the repository's Stems folder.

Run ``python import_stems.py --dry-run`` to inspect counts, then
``python import_stems.py`` after applying the database migrations.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from pathlib import Path

import asyncpg
from dotenv import load_dotenv

from stem_import import StemImportRecord, parse_stem_csv, persist_stem_records


DEFAULT_STEMS_DIR = Path(__file__).resolve().parent.parent / "Stems"


def read_records(directory: Path) -> list[StemImportRecord]:
    files = sorted(directory.glob("*.csv"), key=lambda path: path.name.casefold())
    if not files:
        raise ValueError(f"No CSV files found in {directory}")

    records: list[StemImportRecord] = []
    for path in files:
        try:
            content = path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValueError(f"{path.name}: expected UTF-8 encoded CSV") from exc
        records.extend(parse_stem_csv(path.name, content))
    return records


async def main() -> int:
    parser = argparse.ArgumentParser(description="Import CSV stems and bibliography metadata")
    parser.add_argument("--directory", type=Path, default=DEFAULT_STEMS_DIR)
    parser.add_argument("--dry-run", action="store_true", help="parse and report without connecting to the database")
    args = parser.parse_args()

    try:
        records = read_records(args.directory)
    except (OSError, ValueError) as exc:
        print(str(exc), file=sys.stderr)
        return 2

    unique_texts = {record.text for record in records}
    print(f"CSV rows: {len(records)}")
    print(f"Unique exact stem texts: {len(unique_texts)}")
    print(f"Repeated text rows: {len(records) - len(unique_texts)}")
    print(f"CSV source records to retain: {sum(record.source_row is not None for record in records)}")
    if args.dry_run:
        return 0

    load_dotenv(Path(__file__).resolve().parent / ".env")
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2

    conn = await asyncpg.connect(database_url)
    try:
        async with conn.transaction():
            result = await persist_stem_records(conn, records)
        print(
            "Imported: "
            f"{result['created']} new stems, "
            f"{result['skipped']} duplicate or already-present rows, "
            f"{result['metadata_updated']} metadata rows enriched, "
            f"{result['source_rows']} CSV source rows recorded."
        )
    finally:
        await conn.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
