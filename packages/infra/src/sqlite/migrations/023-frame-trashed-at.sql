-- The trash lists frames by when they entered it: `trashed_at`, epoch ms, an index field like `card_id` (not in the
-- sidecar). Written in the statement that makes a row `trashed` (one time for a whole act), NULL on every row not in the trash.
-- A row already trashed has no known time (no event carries it), so it takes the time it was made: the running maximum of
-- `created_at` in row order, which is `created_at` itself unless a row was made earlier than one before it in row order (a frame
-- kept from the anonymous session); then it keeps today's place (row order) exactly, under everything trashed from now on.
-- Additive, no rebuild.
ALTER TABLE frames ADD COLUMN trashed_at INTEGER;
WITH made AS (
  SELECT rowid AS rid,
         CAST(strftime('%s', created_at) AS INTEGER) * 1000 + CAST(substr(created_at, 21, 3) AS INTEGER) AS ms
    FROM frames WHERE status = 'trashed'
), running AS (
  SELECT rid, MAX(ms) OVER (ORDER BY rid) AS at FROM made
)
UPDATE frames SET trashed_at = (SELECT at FROM running WHERE running.rid = frames.rowid) WHERE status = 'trashed';
CREATE INDEX frames_by_trashed_at ON frames (COALESCE(trashed_at, 0)) WHERE status = 'trashed';
