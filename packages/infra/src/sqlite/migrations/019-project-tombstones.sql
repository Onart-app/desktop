-- One trash for the gallery: a deleted project whose frames still lie in the trash keeps its row as a
-- tombstone, `deleted_at` set and its slug rewritten (`~deleted-<id>`), until its last trashed frame is restored
-- elsewhere or purged. NULL = a live project. No rebuild: frames keep their NOT NULL project and thread. The lookups of a
-- tombstone's trashed frames use `frames_by_key` (project_id first); no index of its own.
ALTER TABLE projects ADD COLUMN deleted_at TEXT;
