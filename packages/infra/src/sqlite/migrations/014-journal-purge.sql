-- The pick journal gains the `purge` action: deleting a trashed frame for good is a change the journal
-- records, like the trash and the restore before it. SQLite cannot change a CHECK in place, so the table is rebuilt
-- as 008 did; every row keeps its `seq`, and the AUTOINCREMENT counter continues from the largest.
CREATE TABLE pick_journal_next (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  frame_id TEXT NOT NULL REFERENCES frames (id),
  thread_id TEXT NOT NULL REFERENCES threads (id),
  action TEXT NOT NULL CHECK (action IN ('star', 'unstar', 'trash', 'restore', 'comment', 'purge')),
  author TEXT NOT NULL,
  at TEXT NOT NULL,
  comment TEXT,
  CHECK (action = 'comment' OR comment IS NULL)
) STRICT;
INSERT INTO pick_journal_next (seq, frame_id, thread_id, action, author, at, comment)
  SELECT seq, frame_id, thread_id, action, author, at, comment FROM pick_journal ORDER BY seq;
DROP TABLE pick_journal;
ALTER TABLE pick_journal_next RENAME TO pick_journal;
CREATE INDEX pick_journal_by_thread ON pick_journal (thread_id, seq);
