-- A workspace's storage place: `folder` is the default subfolder's name inside the gallery (made from the
-- workspace's name by a start step: SQL cannot transliterate), `storage_root` the folder the lead set instead (a Windows path).
-- NULL reads as: no folder yet / the default place. Like every column of an existing table, nothing is rewritten.
ALTER TABLE workspaces ADD COLUMN folder TEXT;
ALTER TABLE workspaces ADD COLUMN storage_root TEXT;
