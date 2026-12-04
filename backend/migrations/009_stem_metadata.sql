-- Store the bibliographic fields that accompany imported narrative stems.
BEGIN;

ALTER TABLE stems ADD COLUMN IF NOT EXISTS literature_category TEXT;
ALTER TABLE stems ADD COLUMN IF NOT EXISTS author_composer TEXT;
ALTER TABLE stems ADD COLUMN IF NOT EXISTS written_year TEXT;
ALTER TABLE stems ADD COLUMN IF NOT EXISTS source_reference TEXT;

CREATE TABLE IF NOT EXISTS stem_import_sources (
    id BIGSERIAL PRIMARY KEY,
    stem_id INT NOT NULL REFERENCES stems(id) ON DELETE CASCADE,
    source_file TEXT NOT NULL,
    source_row INT NOT NULL,
    literature_category TEXT,
    author_composer TEXT,
    written_year TEXT,
    source_reference TEXT,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stem_id, source_file, source_row)
);

CREATE INDEX IF NOT EXISTS idx_stem_import_sources_stem
    ON stem_import_sources (stem_id);

COMMIT;
