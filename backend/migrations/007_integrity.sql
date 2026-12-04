-- ============================================================================
-- 007_integrity — Annotation identity, point events, and data-integrity guards
-- ============================================================================
--
-- This migration is written to be idempotent: it can be re-run safely.
-- It assumes 001 (schema.sql) through 006 have already been applied.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Columns introduced by the overhaul
-- ---------------------------------------------------------------------------

-- The person who actually produced the annotations. Previously the review
-- flow used the batch owner, which is wrong when a reviewer or admin annotates
-- a batch they do not own.
ALTER TABLE batch_stems
    ADD COLUMN IF NOT EXISTS annotator_id INT REFERENCES users(id);

ALTER TABLE batch_stems
    ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;

-- Point events have tl_start = tl_end. The flag makes the intent explicit and
-- lets the UI render a marker instead of a zero-width bar.
ALTER TABLE spans
    ADD COLUMN IF NOT EXISTS is_point BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill: any zero-width span is a point.
UPDATE spans SET is_point = TRUE
WHERE is_point = FALSE AND tl_start IS NOT NULL AND tl_end IS NOT NULL AND tl_end = tl_start;

-- Backfill annotator from the historical completion record, then the batch
-- owner. This is best-effort; new submissions always set it explicitly.
UPDATE batch_stems bs
SET annotator_id = COALESCE(bs.completed_by, b.owner_id)
FROM batches b
WHERE b.id = bs.batch_id AND bs.annotator_id IS NULL;

-- Backfill submission time for stems already in the review pipeline.
UPDATE batch_stems
SET submitted_at = COALESCE(submitted_at, updated_at)
WHERE status = 'pending-review' AND submitted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Nullability / defaults that were missing
-- ---------------------------------------------------------------------------

UPDATE stems SET is_blacklisted = FALSE WHERE is_blacklisted IS NULL;
ALTER TABLE stems ALTER COLUMN is_blacklisted SET DEFAULT FALSE;
ALTER TABLE stems ALTER COLUMN is_blacklisted SET NOT NULL;

UPDATE spans SET source = 'manual' WHERE source IS NULL OR source NOT IN ('manual', 'import');
ALTER TABLE spans ALTER COLUMN source SET DEFAULT 'manual';
ALTER TABLE spans ALTER COLUMN source SET NOT NULL;

UPDATE stems SET source = 'manual' WHERE source IS NULL OR source NOT IN ('manual', 'import');
ALTER TABLE stems ALTER COLUMN source SET DEFAULT 'manual';
ALTER TABLE stems ALTER COLUMN source SET NOT NULL;

UPDATE batch_stems SET updated_at = now() WHERE updated_at IS NULL;
ALTER TABLE batch_stems ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE batch_stems ALTER COLUMN updated_at SET NOT NULL;

UPDATE relations SET is_override = FALSE WHERE is_override IS NULL;
ALTER TABLE relations ALTER COLUMN is_override SET DEFAULT FALSE;
ALTER TABLE relations ALTER COLUMN is_override SET NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Case-insensitive identity uniqueness
-- ---------------------------------------------------------------------------

-- Email comparison in the application is lower-cased; make the database agree.
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_lower ON users (lower(username));

-- Exact-text deduplication for the global stem pool. Import already skips
-- duplicates, but without this index two concurrent imports can both insert.
CREATE UNIQUE INDEX IF NOT EXISTS uq_stems_text ON stems (text);

-- ---------------------------------------------------------------------------
-- 4. CHECK constraints
-- ---------------------------------------------------------------------------
--
-- Each constraint is added only if it does not already exist, so re-running
-- this file is safe. Existing rows are normalised above where necessary.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_role') THEN
        ALTER TABLE users ADD CONSTRAINT chk_users_role
            CHECK (role IN ('annotator', 'reviewer', 'admin'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_batches_status') THEN
        ALTER TABLE batches ADD CONSTRAINT chk_batches_status
            CHECK (status IN ('active', 'released', 'expired'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_batch_stems_status') THEN
        ALTER TABLE batch_stems ADD CONSTRAINT chk_batch_stems_status
            CHECK (status IN (
                'not_started', 'in_progress', 'pending-review',
                'done', 're-evaluate', 'blacklisted', 'released'
            ));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_spans_label_type') THEN
        ALTER TABLE spans ADD CONSTRAINT chk_spans_label_type
            CHECK (label_type IN ('Event', 'Time'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_spans_source') THEN
        ALTER TABLE spans ADD CONSTRAINT chk_spans_source
            CHECK (source IN ('manual', 'import'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_stems_source') THEN
        ALTER TABLE stems ADD CONSTRAINT chk_stems_source
            CHECK (source IN ('manual', 'import'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_spans_interval') THEN
        ALTER TABLE spans ADD CONSTRAINT chk_spans_interval
            CHECK (tl_start <= tl_end);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_spans_char_range') THEN
        ALTER TABLE spans ADD CONSTRAINT chk_spans_char_range
            CHECK (char_end > char_start);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_relations_code') THEN
        ALTER TABLE relations ADD CONSTRAINT chk_relations_code
            CHECK (relation_code BETWEEN -6 AND 6);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_relations_distinct') THEN
        ALTER TABLE relations ADD CONSTRAINT chk_relations_distinct
            CHECK (span_i_id <> span_j_id);
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Operational indexes
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_stem_reviews_batch_created
    ON stem_reviews (batch_stem_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_batch_stems_annotator ON batch_stems (annotator_id);
CREATE INDEX IF NOT EXISTS idx_spans_batch_label
    ON spans (batch_stem_id, label_type, created_at, id);

COMMIT;
