-- Frame history: a frame belongs to a card, and one frame of a card is its main version. `card_id` names the card
-- (a card takes the id of its first frame; a frame that leaves a card takes a fresh `crd_…`), `is_main` marks the one version
-- the gallery shows. The user's marks (position, vote, favourite, comment) live on the main row alone. Additive, no rebuild:
-- every existing frame is its own card and its main, so nothing on screen changes. `card_id` stays nullable in SQL (a raw insert
-- of a test leaves it null and reads as its own card, never meeting the unique index); every writer sets it.
ALTER TABLE frames ADD COLUMN card_id TEXT;
ALTER TABLE frames ADD COLUMN is_main INTEGER NOT NULL DEFAULT 1 CHECK (is_main IN (0, 1));
UPDATE frames SET card_id = id;
CREATE UNIQUE INDEX frames_one_main ON frames (card_id) WHERE is_main = 1;
CREATE INDEX frames_by_card ON frames (card_id);

-- The own order lists mains only (a version holds no place), so its index covers mains only.
DROP INDEX frames_by_position;
CREATE INDEX frames_by_position ON frames (project_id, status, position) WHERE is_main = 1;
