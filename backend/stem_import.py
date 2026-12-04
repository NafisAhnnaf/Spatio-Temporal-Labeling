"""Parse stem CSVs and persist their text and bibliography metadata."""

from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass
from typing import Iterable


@dataclass(frozen=True)
class StemImportRecord:
    text: str
    literature_category: str | None = None
    author_composer: str | None = None
    written_year: str | None = None
    source_reference: str | None = None
    source_file: str | None = None
    source_row: int | None = None


def _header_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", value.casefold()).strip()


_HEADER_ALIASES = {
    "text": {"stem", "stem text", "text", "passage", "content", "story", "description"},
    "literature_category": {"literature category", "category"},
    "author_composer": {"author composer", "author", "composer"},
    "written_year": {"written year", "year"},
    "source_reference": {"source url name", "source url", "source name", "source", "url"},
}


def parse_stem_csv(filename: str, content: str) -> list[StemImportRecord]:
    reader = csv.DictReader(io.StringIO(content, newline=""))
    if not reader.fieldnames:
        raise ValueError(f"{filename}: CSV has no header row")

    columns = {_header_key(name): name for name in reader.fieldnames if name}
    selected: dict[str, str] = {}
    for field, aliases in _HEADER_ALIASES.items():
        column = next((columns[alias] for alias in aliases if alias in columns), None)
        if column:
            selected[field] = column
    if "text" not in selected:
        raise ValueError(f"{filename}: expected a 'Stem' or 'Text' column")

    records: list[StemImportRecord] = []
    for source_row, row in enumerate(reader, start=2):
        text = (row.get(selected["text"]) or "").strip()
        if not text:
            continue
        def value(field: str) -> str | None:
            column = selected.get(field)
            return (row.get(column) or "").strip() or None if column else None

        records.append(StemImportRecord(
            text=text,
            literature_category=value("literature_category"),
            author_composer=value("author_composer"),
            written_year=value("written_year"),
            source_reference=value("source_reference"),
            source_file=filename,
            source_row=source_row,
        ))
    return records


def _metadata(record: StemImportRecord) -> tuple[str | None, ...]:
    return (
        record.literature_category,
        record.author_composer,
        record.written_year,
        record.source_reference,
    )


async def persist_stem_records(conn, records: Iterable[StemImportRecord]) -> dict[str, int]:
    """Insert unique stem text and retain every CSV row as its source record.

    For exact duplicate text, the first row in the supplied order supplies the
    stem's summary fields. Every row remains available in stem_import_sources.
    Existing nonempty metadata is never overwritten by a re-import.
    """
    rows = [record for record in records if record.text.strip()]
    canonical: dict[str, StemImportRecord] = {}
    for record in rows:
        text = record.text.strip()
        if text not in canonical:
            canonical[text] = StemImportRecord(
                text=text,
                literature_category=record.literature_category,
                author_composer=record.author_composer,
                written_year=record.written_year,
                source_reference=record.source_reference,
            )

    if not canonical:
        return {"created": 0, "skipped": 0, "metadata_updated": 0, "source_rows": 0}

    texts = list(canonical)
    existing_rows = await conn.fetch(
        "SELECT id, text, literature_category, author_composer, written_year, source_reference "
        "FROM stems WHERE text = ANY($1::text[])",
        texts,
    )
    existing = {row["text"]: row for row in existing_rows}
    new_records = [record for text, record in canonical.items() if text not in existing]

    if new_records:
        await conn.executemany(
            """INSERT INTO stems (
                   text, word_count, source, literature_category,
                   author_composer, written_year, source_reference
               ) VALUES ($1, $2, 'import', $3, $4, $5, $6)
               ON CONFLICT ((md5(text))) DO NOTHING""",
            [
                (record.text, len(record.text.split()), *_metadata(record))
                for record in new_records
            ],
        )

    id_rows = await conn.fetch(
        "SELECT id, text FROM stems WHERE text = ANY($1::text[])", texts
    )
    stem_ids = {row["text"]: row["id"] for row in id_rows}
    missing = set(texts) - stem_ids.keys()
    if missing:
        raise RuntimeError("Stem text hash collision detected; no source rows were saved")

    metadata_updates = []
    metadata_updated = 0
    for text, record in canonical.items():
        current = existing.get(text)
        if not current:
            continue
        incoming = _metadata(record)
        if any(old is None and new is not None for old, new in zip(
            (current["literature_category"], current["author_composer"], current["written_year"], current["source_reference"]),
            incoming,
        )):
            metadata_updated += 1
            metadata_updates.append((stem_ids[text], *incoming))
    if metadata_updates:
        await conn.executemany(
            """UPDATE stems SET
                   literature_category = COALESCE(literature_category, $2),
                   author_composer = COALESCE(author_composer, $3),
                   written_year = COALESCE(written_year, $4),
                   source_reference = COALESCE(source_reference, $5)
               WHERE id = $1""",
            metadata_updates,
        )

    source_rows = [
        (
            stem_ids[record.text.strip()], record.source_file, record.source_row,
            record.literature_category, record.author_composer,
            record.written_year, record.source_reference,
        )
        for record in rows
        if record.source_file is not None and record.source_row is not None
    ]
    if source_rows:
        await conn.executemany(
            """INSERT INTO stem_import_sources (
                   stem_id, source_file, source_row, literature_category,
                   author_composer, written_year, source_reference
               ) VALUES ($1, $2, $3, $4, $5, $6, $7)
               ON CONFLICT (stem_id, source_file, source_row) DO UPDATE SET
                   literature_category = EXCLUDED.literature_category,
                   author_composer = EXCLUDED.author_composer,
                   written_year = EXCLUDED.written_year,
                   source_reference = EXCLUDED.source_reference""",
            source_rows,
        )

    return {
        "created": len(new_records),
        "skipped": len(rows) - len(new_records),
        "metadata_updated": metadata_updated,
        "source_rows": len(source_rows),
    }
