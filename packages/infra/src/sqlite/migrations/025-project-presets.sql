-- Presets can belong to a project and a third kind appears: `project_id` is the project a text is the own of
-- (NULL = global, shown in every project, as every row was until now), and `kind` takes `style`, the paragraph a series repeats
-- in every prompt. SQLite cannot change a CHECK in place, so the table is rebuilt as 014 and 015 did; no other table points at
-- `presets`, and every row keeps its place in the order. A project's removal deletes its presets (project-repository.ts).
CREATE TABLE presets_next (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('prompt', 'negative', 'style')),
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  builtin INTEGER NOT NULL CHECK (builtin IN (0, 1)),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  project_id TEXT REFERENCES projects (id)
) STRICT;
INSERT INTO presets_next (id, kind, name, text, builtin, position, created_at)
  SELECT id, kind, name, text, builtin, position, created_at FROM presets ORDER BY rowid;
DROP TABLE presets;
ALTER TABLE presets_next RENAME TO presets;
CREATE INDEX presets_by_kind ON presets (kind, project_id, position);
