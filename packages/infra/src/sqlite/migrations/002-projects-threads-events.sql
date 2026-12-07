-- Projects, their threads and the persisted event stream.
-- output_root holds the canonical Windows path; the repository builds the { win, wsl } pair.
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  output_root TEXT NOT NULL,
  default_model TEXT,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  slug TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (project_id, slug)
) STRICT;

-- AUTOINCREMENT: an id is never reused after the oldest rows are pruned, so a client's
-- Last-Event-ID always means "after this one". data is the event's JSON payload.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  at TEXT NOT NULL,
  data TEXT NOT NULL
) STRICT;
