-- A project sent to the trash keeps its rows, not only its trashed frames: it is a soft tombstone, `deleted_at` set
-- and its slug rewritten as for any tombstone (019), with `soft_slug` holding the slug it had so that `projects.undelete` can
-- give it back. NULL = not soft: a live project, or an old tombstone whose rows `bury` removed (those cannot come back).
-- Additive, no rebuild.
ALTER TABLE projects ADD COLUMN soft_slug TEXT;
