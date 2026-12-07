-- Stars, trash and the pick journal.
-- `starred` is the frame's current star; the frame's JSON (`data`) does not carry it, like
-- `status`. Trash moves the files, the row only records where they are now (`data.files`).
ALTER TABLE frames ADD COLUMN starred INTEGER NOT NULL DEFAULT 0;
CREATE INDEX frames_by_star ON frames (starred, status);

-- Append-only: every star, unstar, trash and restore with who did it and when. `onart picks`
-- reads it by `seq` and thread. `thread_id` is copied from the frame so the
-- journal can be read per thread without a join.
CREATE TABLE pick_journal (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  frame_id TEXT NOT NULL REFERENCES frames (id),
  thread_id TEXT NOT NULL REFERENCES threads (id),
  action TEXT NOT NULL CHECK (action IN ('star', 'unstar', 'trash', 'restore')),
  author TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
CREATE INDEX pick_journal_by_thread ON pick_journal (thread_id, seq);
