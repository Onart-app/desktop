-- The user's comments on frames and agents' notes.
-- `comment` is the frame's current comment (null: none), in the index like `starred`.
ALTER TABLE frames ADD COLUMN comment TEXT;

-- A note turn (`turns.post`) names frames and may be about a generation turn; the feed attaches
-- the note to that turn's group. `frame_ids` is a JSON array.
ALTER TABLE turns ADD COLUMN frame_ids TEXT;
ALTER TABLE turns ADD COLUMN about_turn_id TEXT;
CREATE INDEX turns_by_about ON turns (about_turn_id) WHERE about_turn_id IS NOT NULL;

-- The journal gains the `comment` action and the column that carries the new text (null on a
-- `comment` entry: the comment was deleted). SQLite cannot change a CHECK in place, so the table
-- is rebuilt; every row keeps its `seq`, and the AUTOINCREMENT counter continues from the largest.
CREATE TABLE pick_journal_next (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  frame_id TEXT NOT NULL REFERENCES frames (id),
  thread_id TEXT NOT NULL REFERENCES threads (id),
  action TEXT NOT NULL CHECK (action IN ('star', 'unstar', 'trash', 'restore', 'comment')),
  author TEXT NOT NULL,
  at TEXT NOT NULL,
  comment TEXT,
  CHECK (action = 'comment' OR comment IS NULL)
) STRICT;
INSERT INTO pick_journal_next (seq, frame_id, thread_id, action, author, at)
  SELECT seq, frame_id, thread_id, action, author, at FROM pick_journal ORDER BY seq;
DROP TABLE pick_journal;
ALTER TABLE pick_journal_next RENAME TO pick_journal;
CREATE INDEX pick_journal_by_thread ON pick_journal (thread_id, seq);
