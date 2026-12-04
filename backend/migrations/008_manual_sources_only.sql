-- Restrict annotation provenance to human-created or imported records.
-- Existing rows with any other source are retained and normalized to manual.
BEGIN;

UPDATE spans
SET source = 'manual'
WHERE source IS NULL OR source NOT IN ('manual', 'import');

UPDATE stems
SET source = 'manual'
WHERE source IS NULL OR source NOT IN ('manual', 'import');

ALTER TABLE spans DROP CONSTRAINT IF EXISTS chk_spans_source;
ALTER TABLE spans ADD CONSTRAINT chk_spans_source
    CHECK (source IN ('manual', 'import'));

ALTER TABLE stems DROP CONSTRAINT IF EXISTS chk_stems_source;
ALTER TABLE stems ADD CONSTRAINT chk_stems_source
    CHECK (source IN ('manual', 'import'));

COMMIT;
