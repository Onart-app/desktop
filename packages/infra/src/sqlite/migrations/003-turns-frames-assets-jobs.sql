-- Turns, frames, imported assets and jobs.
-- Frames and turns keep their whole contract object as JSON in `data`/`request`; the other
-- columns are what queries filter and sort by. The sidecar JSON next to each PNG is the
-- source of truth for frames (`onart reindex`, later); this table is an index.
CREATE TABLE turns (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  thread_id TEXT NOT NULL REFERENCES threads (id),
  author TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT,
  request TEXT,
  job_ids TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX turns_by_thread ON turns (thread_id, created_at);

-- base_name is the file name without its extension; it is unique per thread folder, also for
-- trashed frames, which keep their name so they can be restored.
CREATE TABLE frames (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects (id),
  thread_id TEXT NOT NULL REFERENCES threads (id),
  turn_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  status TEXT NOT NULL,
  base_name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (project_id, thread_id, base_name)
) STRICT;
CREATE INDEX frames_by_key ON frames (project_id, key, status);
CREATE INDEX frames_by_thread ON frames (thread_id);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  sha256 TEXT NOT NULL,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (project_id, sha256)
) STRICT;

-- resolved is the ResolvedJob (the adapter's input), warnings a JSON array, key the frame key.
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  turn_id TEXT NOT NULL REFERENCES turns (id),
  project_id TEXT NOT NULL REFERENCES projects (id),
  thread_id TEXT NOT NULL REFERENCES threads (id),
  author TEXT NOT NULL,
  model TEXT NOT NULL,
  mode TEXT NOT NULL,
  seed INTEGER NOT NULL,
  state TEXT NOT NULL,
  priority INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  progress TEXT,
  error TEXT,
  frame_id TEXT REFERENCES frames (id),
  key TEXT NOT NULL,
  resolved TEXT NOT NULL,
  warnings TEXT NOT NULL,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
) STRICT;
CREATE INDEX jobs_by_state ON jobs (state);
CREATE INDEX jobs_by_turn ON jobs (turn_id);
CREATE INDEX jobs_by_thread ON jobs (thread_id);
