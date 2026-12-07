-- A restorer (a ×1 model that cleans a frame instead of enlarging it) is a helper kind of its own, and the studio keeps where a
-- downloaded one came from as it does for the other kinds. Without it the row was refused, so the studio's own restorer read as
-- placed by hand and no delete reached it. SQLite cannot change a CHECK in place, so the table is rebuilt as 025 did; no other
-- table points at `helper_origins`, and every row is copied as it stands.
CREATE TABLE helper_origins_next (
  sha256 TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('preview-decoder', 'cutout', 'restorer', 'upscaler')),
  file TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('seed', 'openmodeldb', 'huggingface', 'github', 'local')),
  url TEXT NOT NULL
) STRICT;
INSERT INTO helper_origins_next (sha256, kind, file, bytes, source, url)
  SELECT sha256, kind, file, bytes, source, url FROM helper_origins;
DROP TABLE helper_origins;
ALTER TABLE helper_origins_next RENAME TO helper_origins;
