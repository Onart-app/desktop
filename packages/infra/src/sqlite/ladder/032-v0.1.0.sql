-- The studio's database as the first release (v0.1.0) left it: schema 032 and a few rows in every table the way a studio that
-- had been used for a while would hold them. It is a record of what shipped, never edited: the ladder test migrates it to the
-- current schema and reads it back. Later released schemas are the files after this one, each applied on top of the one before.
CREATE TABLE schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT;
CREATE TABLE studio_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('normal', 'anonymous')),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
, icon TEXT, color TEXT, folder TEXT, storage_root TEXT) STRICT;
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  output_root TEXT NOT NULL,
  default_model TEXT,
  created_at TEXT NOT NULL,
  pinned_at TEXT,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id)
, position INTEGER NOT NULL DEFAULT 0, deleted_at TEXT, soft_slug TEXT) STRICT;
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  slug TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (project_id, slug)
) STRICT;
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  at TEXT NOT NULL,
  data TEXT NOT NULL
, workspace_id TEXT) STRICT;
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
, frame_ids TEXT, about_turn_id TEXT) STRICT;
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
  created_at TEXT NOT NULL, comment TEXT, vote TEXT CHECK (vote IN ('like', 'dislike')), favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)), position INTEGER NOT NULL DEFAULT 0, card_id TEXT, is_main INTEGER NOT NULL DEFAULT 1 CHECK (is_main IN (0, 1)), trashed_at INTEGER,
  UNIQUE (project_id, thread_id, base_name)
) STRICT;
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  sha256 TEXT NOT NULL,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  path TEXT NOT NULL,
  created_at TEXT NOT NULL, moving TEXT,
  UNIQUE (project_id, sha256)
) STRICT;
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
, postprocess TEXT, estimate REAL) STRICT;
CREATE TABLE lora_trigger_words (
  name TEXT PRIMARY KEY COLLATE NOCASE,
  words TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE lora_origins (
  sha256 TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  revision TEXT NOT NULL,
  path TEXT NOT NULL,
  label TEXT NOT NULL,
  trigger_words TEXT NOT NULL,
  trigger_source TEXT CHECK (trigger_source IN ('card', 'readme', 'examples')),
  license TEXT,
  nsfw INTEGER NOT NULL CHECK (nsfw IN (0, 1)),
  kind TEXT NOT NULL CHECK (kind IN ('image', 'edit')),
  downloaded_at INTEGER NOT NULL
, readme TEXT NOT NULL DEFAULT '', examples TEXT NOT NULL DEFAULT '[]') STRICT;
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  name TEXT NOT NULL,
  values_json TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE presets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('prompt', 'negative', 'style')),
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  builtin INTEGER NOT NULL CHECK (builtin IN (0, 1)),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  project_id TEXT REFERENCES projects (id)
) STRICT;
CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, name)
) STRICT;
CREATE TABLE collection_frames (
  collection_id TEXT NOT NULL REFERENCES collections (id),
  frame_id TEXT NOT NULL REFERENCES frames (id),
  PRIMARY KEY (collection_id, frame_id)
) STRICT;
CREATE TABLE pick_journal (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  frame_id TEXT NOT NULL REFERENCES frames (id),
  thread_id TEXT NOT NULL REFERENCES threads (id),
  action TEXT NOT NULL CHECK (action IN ('like', 'dislike', 'clear', 'trash', 'restore', 'comment', 'purge')),
  author TEXT NOT NULL,
  at TEXT NOT NULL,
  comment TEXT,
  CHECK (action = 'comment' OR comment IS NULL)
) STRICT;
CREATE TABLE llm_origins (
  sha256 TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  revision TEXT NOT NULL,
  path TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('model', 'projector')),
  quant TEXT NOT NULL,
  pair_sha256 TEXT
) STRICT;
CREATE TABLE agent_calls (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('mcp', 'cli')),
  agent TEXT NOT NULL,
  action TEXT NOT NULL,
  procedures INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  turn_id TEXT
) STRICT;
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
CREATE TABLE spend_entries (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  request_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  frame_id TEXT,
  units REAL,
  unit_price REAL,
  currency TEXT NOT NULL,
  amount REAL NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('charged', 'maybe'))
) STRICT;
CREATE TABLE helper_origins (
  sha256 TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('preview-decoder', 'cutout', 'restorer', 'upscaler')),
  file TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('seed', 'openmodeldb', 'huggingface', 'github', 'local')),
  url TEXT NOT NULL
) STRICT;
CREATE INDEX projects_by_workspace ON projects (workspace_id);
CREATE INDEX events_by_workspace ON events (workspace_id) WHERE workspace_id IS NOT NULL;
CREATE INDEX frames_by_favorite ON frames (project_id) WHERE favorite = 1;
CREATE INDEX turns_by_thread ON turns (thread_id, created_at);
CREATE INDEX frames_by_key ON frames (project_id, key, status);
CREATE INDEX frames_by_thread ON frames (thread_id);
CREATE INDEX jobs_by_state ON jobs (state);
CREATE INDEX jobs_by_turn ON jobs (turn_id);
CREATE INDEX jobs_by_thread ON jobs (thread_id);
CREATE INDEX frames_by_vote ON frames (vote, status);
CREATE INDEX pick_journal_by_thread ON pick_journal (thread_id, seq);
CREATE INDEX profiles_by_model ON profiles (model);
CREATE INDEX presets_by_kind ON presets (kind, project_id, position);
CREATE INDEX turns_by_about ON turns (about_turn_id) WHERE about_turn_id IS NOT NULL;
CREATE INDEX turns_by_project ON turns (project_id, created_at);
CREATE INDEX agent_calls_by_start ON agent_calls (started_at);
CREATE INDEX frames_by_position ON frames (project_id, status, position) WHERE is_main = 1;
CREATE UNIQUE INDEX frames_one_main ON frames (card_id) WHERE is_main = 1;
CREATE INDEX frames_by_card ON frames (card_id);
CREATE INDEX frames_by_trashed_at ON frames (COALESCE(trashed_at, 0)) WHERE status = 'trashed';
CREATE INDEX collection_frames_by_frame ON collection_frames (frame_id);
CREATE INDEX board_notes_by_workspace ON board_notes (workspace_id);
CREATE INDEX board_notes_by_project ON board_notes (project_id);
CREATE INDEX spend_entries_by_at ON spend_entries (at);
CREATE UNIQUE INDEX spend_entries_by_request ON spend_entries (provider, request_id);
CREATE TRIGGER spend_entries_never_changed BEFORE UPDATE ON spend_entries
BEGIN
  SELECT RAISE(ABORT, 'a spend entry is never changed');
END;
CREATE TRIGGER spend_entries_never_deleted BEFORE DELETE ON spend_entries
BEGIN
  SELECT RAISE(ABORT, 'a spend entry is never deleted');
END;

INSERT INTO schema_version (version, name, applied_at) VALUES
  (1, '001-studio-meta', '2026-11-20T09:00:00.000Z'),
  (2, '002-projects-threads-events', '2026-11-20T09:00:00.000Z'),
  (3, '003-turns-frames-assets-jobs', '2026-11-20T09:00:00.000Z'),
  (4, '004-job-postprocess', '2026-11-20T09:00:00.000Z'),
  (5, '005-lora-trigger-words', '2026-11-20T09:00:00.000Z'),
  (6, '006-frame-stars-journal', '2026-11-20T09:00:00.000Z'),
  (7, '007-library', '2026-11-20T09:00:00.000Z'),
  (8, '008-comments-notes', '2026-11-20T09:00:00.000Z'),
  (9, '009-lora-origins', '2026-11-20T09:00:00.000Z'),
  (10, '010-llm-origins', '2026-11-20T09:00:00.000Z'),
  (11, '011-lora-origin-card', '2026-11-20T09:00:00.000Z'),
  (12, '012-project-pins', '2026-11-20T09:00:00.000Z'),
  (13, '013-agent-calls', '2026-11-20T09:00:00.000Z'),
  (14, '014-journal-purge', '2026-11-20T09:00:00.000Z'),
  (15, '015-frame-votes', '2026-11-20T09:00:00.000Z'),
  (16, '016-workspaces', '2026-11-20T09:00:00.000Z'),
  (17, '017-frame-favorites', '2026-11-20T09:00:00.000Z'),
  (18, '018-own-order', '2026-11-20T09:00:00.000Z'),
  (19, '019-project-tombstones', '2026-11-20T09:00:00.000Z'),
  (20, '020-workspace-look', '2026-11-20T09:00:00.000Z'),
  (21, '021-workspace-storage', '2026-11-20T09:00:00.000Z'),
  (22, '022-frame-cards', '2026-11-20T09:00:00.000Z'),
  (23, '023-frame-trashed-at', '2026-11-20T09:00:00.000Z'),
  (24, '024-project-soft-tombstone', '2026-11-20T09:00:00.000Z'),
  (25, '025-project-presets', '2026-11-20T09:00:00.000Z'),
  (26, '026-collections', '2026-11-20T09:00:00.000Z'),
  (27, '027-helper-origins', '2026-11-20T09:00:00.000Z'),
  (28, '028-asset-moving', '2026-11-20T09:00:00.000Z'),
  (29, '029-board', '2026-11-20T09:00:00.000Z'),
  (30, '030-workspace-order', '2026-11-20T09:00:00.000Z'),
  (31, '031-spend-ledger', '2026-11-20T09:00:00.000Z'),
  (32, '032-helper-origins-restorer', '2026-11-20T09:00:00.000Z');

INSERT INTO studio_meta (key, value) VALUES ('created_by', 'v0.1.0');
INSERT INTO workspaces (id, name, kind, position, created_at, icon, color, folder, storage_root) VALUES
  ('wsp_0000000000', 'Main', 'normal', 0, '2026-11-20T09:00:00.000Z', NULL, NULL, NULL, NULL),
  ('wsp_aaaaaaaaaa', 'Client work', 'normal', 1, '2026-11-21T09:00:00.000Z', 'briefcase', 'blue', NULL, NULL);
INSERT INTO projects (id, slug, name, output_root, default_model, created_at, pinned_at, workspace_id, position) VALUES
  ('prj_aaaaaaaaaa', 'fern', 'Fern', 'E:\out\fern', 'stub', '2026-11-21T10:00:00.000Z', '2026-11-22T10:00:00.000Z', 'wsp_0000000000', 1),
  ('prj_bbbbbbbbbb', 'harbour', 'Harbour', 'E:\out\harbour', NULL, '2026-11-21T11:00:00.000Z', NULL, 'wsp_aaaaaaaaaa', 2);
INSERT INTO threads (id, project_id, slug, created_at) VALUES
  ('thr_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'red-scarf', '2026-11-21T10:05:00.000Z'),
  ('thr_bbbbbbbbbb', 'prj_bbbbbbbbbb', 'main', '2026-11-21T11:05:00.000Z');
INSERT INTO turns (id, project_id, thread_id, author, kind, message, request, job_ids, created_at, frame_ids, about_turn_id) VALUES
  ('trn_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'lead', 'generate', NULL,
   '{"projectId":"prj_aaaaaaaaaa","threadId":"thr_aaaaaaaaaa","model":"stub","mode":"pattern","prompt":"a red scarf","seeds":[1]}',
   '["job_aaaaaaaaaa"]', '2026-11-21T10:10:00.000Z', NULL, NULL),
  ('trn_bbbbbbbbbb', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'agent:scout', 'note', 'liked the first', NULL,
   '[]', '2026-11-21T10:20:00.000Z', NULL, 'trn_aaaaaaaaaa');
INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at, comment, vote, favorite, position, card_id, is_main, trashed_at) VALUES
  ('frm_0000000001', '1111111111111111111111111111111111111111111111111111111111111111', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa', 'job_aaaaaaaaaa', 'active', 'red-scarf_stub_s1',
   '{"origin":"generated","id":"frm_0000000001","key":"1111111111111111111111111111111111111111111111111111111111111111","imageSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","projectId":"prj_aaaaaaaaaa","threadId":"thr_aaaaaaaaaa","turnId":"trn_aaaaaaaaaa","jobId":"job_aaaaaaaaaa","author":"lead","model":"stub","adapterVersion":"1.0.0+stub","engineVersion":"stub 1","mode":"pattern","profile":"standard","prompt":"a red scarf","promptResolved":"a red scarf","negative":"","seed":1,"width":512,"height":512,"steps":6,"cfg":3,"transparent":false,"refs":[],"loras":[],"parentId":null,"warnings":[],"timings":{"queueMs":1,"runMs":2},"createdAt":"2026-11-21T10:12:00.000Z","files":{"image":{"win":"E:\\out\\fern\\red-scarf\\red-scarf_stub_s1.png","wsl":"/mnt/e/out/fern/red-scarf/red-scarf_stub_s1.png"},"sidecar":{"win":"E:\\out\\fern\\red-scarf\\red-scarf_stub_s1.json","wsl":"/mnt/e/out/fern/red-scarf/red-scarf_stub_s1.json"}}}',
   '2026-11-21T10:12:00.000Z', 'the good one', 'like', 1, 1, 'frm_0000000001', 1, NULL),
  ('frm_0000000002', '2222222222222222222222222222222222222222222222222222222222222222', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'trn_aaaaaaaaaa', 'job_aaaaaaaaaa', 'trashed', 'red-scarf_stub_s2',
   '{"origin":"generated","id":"frm_0000000002","key":"2222222222222222222222222222222222222222222222222222222222222222","imageSha256":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","projectId":"prj_aaaaaaaaaa","threadId":"thr_aaaaaaaaaa","turnId":"trn_aaaaaaaaaa","jobId":"job_aaaaaaaaaa","author":"lead","model":"stub","adapterVersion":"1.0.0+stub","engineVersion":"stub 1","mode":"pattern","profile":"standard","prompt":"a red scarf","promptResolved":"a red scarf","negative":"","seed":2,"width":512,"height":512,"steps":6,"cfg":3,"transparent":false,"refs":[],"loras":[],"parentId":null,"warnings":[],"timings":{"queueMs":1,"runMs":2},"createdAt":"2026-11-21T10:13:00.000Z","files":{"image":{"win":"E:\\out\\fern\\red-scarf\\red-scarf_stub_s2.png","wsl":"/mnt/e/out/fern/red-scarf/red-scarf_stub_s2.png"},"sidecar":{"win":"E:\\out\\fern\\red-scarf\\red-scarf_stub_s2.json","wsl":"/mnt/e/out/fern/red-scarf/red-scarf_stub_s2.json"}}}',
   '2026-11-21T10:13:00.000Z', NULL, 'dislike', 0, 2, 'frm_0000000002', 1, 1795000000000);
INSERT INTO assets (id, project_id, sha256, name, format, width, height, path, created_at, moving) VALUES
  ('ast_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', 'reference.png', 'png', 640, 480, 'E:\out\fern\_assets\reference.png', '2026-11-21T10:30:00.000Z', NULL);
INSERT INTO jobs (id, turn_id, project_id, thread_id, author, model, mode, seed, state, priority, attempts, progress, error, frame_id, key, resolved, warnings, created_at, started_at, finished_at, postprocess, estimate) VALUES
  ('job_aaaaaaaaaa', 'trn_aaaaaaaaaa', 'prj_aaaaaaaaaa', 'thr_aaaaaaaaaa', 'lead', 'stub', 'pattern', 1, 'done', 10, 1, NULL, NULL, 'frm_0000000001',
   '1111111111111111111111111111111111111111111111111111111111111111',
   '{"jobId":"job_aaaaaaaaaa","model":"stub","adapterVersion":"1.0.0+stub","mode":"pattern","profile":"standard","prompt":"a red scarf","promptResolved":"a red scarf","negative":"","seed":1,"width":512,"height":512,"steps":6,"cfg":3,"transparent":false,"refs":[],"loras":[]}',
   '["one warning"]', '2026-11-21T10:10:00.000Z', '2026-11-21T10:11:00.000Z', '2026-11-21T10:12:00.000Z', NULL, 2.5);
INSERT INTO lora_trigger_words (name, words, updated_at) VALUES ('Red-Scarf-Lora', 'redscarf', '2026-11-22T09:00:00.000Z');
INSERT INTO llm_origins (sha256, repo, revision, path, role, quant, pair_sha256) VALUES
  ('fdedd781c9ce676ab66b018ca247ff78e8a33c98098a822c1e2d5075e7718f66', 'unsloth/Qwen3.5-4B-GGUF', 'e87f176479d0855a907a41277aca2f8ee7a09523', 'Qwen3.5-4B-Q6_K.gguf', 'model', 'Q6_K', 'cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864'),
  ('cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864', 'unsloth/Qwen3.5-4B-GGUF', 'e87f176479d0855a907a41277aca2f8ee7a09523', 'mmproj-F16.gguf', 'projector', '', NULL);
INSERT INTO lora_origins (sha256, repo, revision, path, label, trigger_words, trigger_source, license, nsfw, kind, downloaded_at, readme, examples) VALUES
  ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'someone/red-scarf', 'abc123', 'red-scarf.safetensors', 'Red scarf', '["redscarf"]', 'card', 'mit', 0, 'image', 1795000000000, '', '[]');
INSERT INTO profiles (id, model, name, values_json, created_at) VALUES
  ('prf_aaaaaaaaaa', 'stub', 'Quick', '{"steps":4,"cfg":1,"cfgWithNegative":2.5}', '2026-11-22T09:00:00.000Z');
INSERT INTO presets (id, kind, name, text, builtin, position, created_at, project_id) VALUES
  ('pre_nb00000001', 'negative', 'General', 'blurry, low quality, jpeg artifacts, noise, banding, oversharpened, watermark, signature, logo, cropped', 1, 1, '2026-11-20T09:00:00.000Z', NULL),
  ('pre_nb00000007', 'negative', 'No text', 'text, letters, words, captions, typography, watermark, logo, signature', 1, 7, '2026-11-20T09:00:00.000Z', NULL),
  ('pre_aaaaaaaaaa', 'style', 'Soft light', 'soft window light, muted colours', 0, 8, '2026-11-22T09:00:00.000Z', 'prj_aaaaaaaaaa');
INSERT INTO collections (id, workspace_id, name, created_at) VALUES ('col_aaaaaaaaaa', 'wsp_0000000000', 'Favourites', '2026-11-22T09:30:00.000Z');
INSERT INTO collection_frames (collection_id, frame_id) VALUES ('col_aaaaaaaaaa', 'frm_0000000001');
INSERT INTO pick_journal (frame_id, thread_id, action, author, at, comment) VALUES
  ('frm_0000000001', 'thr_aaaaaaaaaa', 'like', 'lead', '2026-11-21T10:15:00.000Z', NULL),
  ('frm_0000000001', 'thr_aaaaaaaaaa', 'comment', 'agent:scout', '2026-11-21T10:16:00.000Z', 'the good one'),
  ('frm_0000000002', 'thr_aaaaaaaaaa', 'trash', 'lead', '2026-11-21T10:17:00.000Z', NULL);
INSERT INTO agent_calls (id, started_at, ended_at, channel, agent, action, procedures, outcome, duration_ms, turn_id) VALUES
  ('cli:gen:00000000-0000-4000-8000-000000000001', '2026-11-21T10:10:00.000Z', '2026-11-21T10:10:02.000Z', 'cli', 'scout', 'gen run', 2, 'ok', 2000, 'trn_aaaaaaaaaa');
INSERT INTO events (type, at, data, workspace_id) VALUES
  ('pick.changed', '2026-11-21T10:15:00.000Z', '{"type":"pick.changed","data":{"author":"lead"}}', 'wsp_0000000000');
INSERT INTO board_sections (project_id, x, y) VALUES ('prj_aaaaaaaaaa', 10, 20);
INSERT INTO board_cards (card_id, x, y, seq) VALUES ('frm_0000000001', 30, 40, 1);
INSERT INTO board_notes (id, workspace_id, project_id, x, y, width, text, author, created_at, updated_at) VALUES
  ('nte_aaaaaaaaaa', 'wsp_0000000000', 'prj_aaaaaaaaaa', 5, 6, 200, 'try a warmer light', 'lead', '2026-11-22T10:00:00.000Z', '2026-11-22T10:00:00.000Z');
INSERT INTO spend_entries (id, at, provider, model, endpoint, request_id, job_id, frame_id, units, unit_price, currency, amount, state) VALUES
  ('spd_aaaaaaaaaa', '2026-11-22T11:00:00.000Z', 'fal', 'cloud-model', 'fal-ai/model', 'req-1', 'job_aaaaaaaaaa', 'frm_0000000001', 1, 0.04, 'USD', 0.04, 'charged');
INSERT INTO helper_origins (sha256, kind, file, bytes, source, url) VALUES
  ('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'upscaler', '4x-upscaler.pth', 67000000, 'openmodeldb', 'https://openmodeldb.info/models/4x-upscaler'),
  ('9999999999999999999999999999999999999999999999999999999999999999', 'restorer', 'restore.pth', 340000000, 'github', 'https://github.com/example/restore/releases/restore.pth');
