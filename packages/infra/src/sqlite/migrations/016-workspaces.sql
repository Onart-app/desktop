-- foreign-keys: off
-- Workspaces: a row above projects. Every project that exists now belongs to «Основний». The id is a fixed one
-- (`MAIN_WORKSPACE_ID` in contracts) so the migration and the code agree without a lookup.
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('normal', 'anonymous')),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
INSERT INTO workspaces (id, name, kind, position, created_at)
  VALUES ('wsp_0000000000', 'Основний', 'normal', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- SQLite cannot add `workspace_id NOT NULL REFERENCES workspaces` to a table with foreign keys on, so `projects` is rebuilt:
-- the new table is created and filled, the old one dropped, the new one renamed. threads, turns, frames, assets and jobs point
-- at `projects (id)` by name, so they find the new table once it has the old name; the first line above makes the runner run
-- this with foreign keys off and check `foreign_key_check` before it commits.
CREATE TABLE projects_next (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  output_root TEXT NOT NULL,
  default_model TEXT,
  created_at TEXT NOT NULL,
  pinned_at TEXT,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id)
) STRICT;
INSERT INTO projects_next (id, slug, name, output_root, default_model, created_at, pinned_at, workspace_id)
  SELECT id, slug, name, output_root, default_model, created_at, pinned_at, 'wsp_0000000000' FROM projects ORDER BY rowid;
DROP TABLE projects;
ALTER TABLE projects_next RENAME TO projects;
CREATE INDEX projects_by_workspace ON projects (workspace_id);

-- The events of a project (and of a workspace itself) carry its workspace, so the stream can keep an anonymous session's from
-- an agent. No reference: an event outlives the rows it was about until it is pruned.
ALTER TABLE events ADD COLUMN workspace_id TEXT;
CREATE INDEX events_by_workspace ON events (workspace_id) WHERE workspace_id IS NOT NULL;
