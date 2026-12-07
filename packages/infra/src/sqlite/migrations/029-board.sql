-- The board (one per workspace, no row of its own): what was moved or written on it. A section is a project; its place is kept only
-- once it was moved (`board_sections`, the section's anchor). A frame's place (`board_cards`) is relative to its section's anchor and
-- belongs to a card, so it stays when the card's main passes to another version; `seq` orders the moves (later is drawn on top). A
-- card is no row of `frames` when it is a `crd_…`, so `card_id` points at nothing. A
-- note (`board_notes`) is in a section (its place relative to it) or on the board (absolute). The ends of these rows are written
-- where their owners go: a card's purge, a card's move to another project and a project's removal (frame-repository.ts,
-- project-repository.ts), a project's move to another workspace and a workspace's removal (project-repository.ts,
-- workspace-repository.ts). A trashed card or project keeps its rows. Additive, no rebuild.
CREATE TABLE board_sections (
  project_id TEXT PRIMARY KEY REFERENCES projects (id),
  x REAL NOT NULL,
  y REAL NOT NULL
) STRICT;
CREATE TABLE board_cards (
  card_id TEXT PRIMARY KEY,
  x REAL NOT NULL,
  y REAL NOT NULL,
  seq INTEGER NOT NULL
) STRICT;
CREATE TABLE board_notes (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  project_id TEXT REFERENCES projects (id),
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
  author TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX board_notes_by_workspace ON board_notes (workspace_id);
CREATE INDEX board_notes_by_project ON board_notes (project_id);
