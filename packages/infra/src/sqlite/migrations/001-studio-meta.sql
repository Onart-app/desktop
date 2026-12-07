-- Key-value facts about this studio database (e.g. which data dir created it).
-- The first migration is deliberately small: real tables arrive with their tasks (2.6, 2.7).
CREATE TABLE studio_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
