-- Long stem text can exceed PostgreSQL's btree entry-size limit. Index a
-- fixed-size digest for concurrent exact-text import deduplication instead.
BEGIN;

DROP INDEX IF EXISTS uq_stems_text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_stems_text_hash ON stems (md5(text));

COMMIT;
