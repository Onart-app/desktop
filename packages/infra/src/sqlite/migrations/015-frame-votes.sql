-- The star becomes a vote: `vote` is the frame's current like or dislike (NULL: none), in the index like
-- `comment`; the frame's JSON (`data`) does not carry it. A starred frame becomes a liked one.
ALTER TABLE frames ADD COLUMN vote TEXT CHECK (vote IN ('like', 'dislike'));
UPDATE frames SET vote = 'like' WHERE starred = 1;
DROP INDEX frames_by_star;
ALTER TABLE frames DROP COLUMN starred;
CREATE INDEX frames_by_vote ON frames (vote, status);

-- The pick journal records `like`, `dislike` and `clear` instead of `star` and `unstar`. SQLite cannot change a CHECK
-- in place, so the table is rebuilt as 014 did; every row keeps its `seq`. An old `star` reads as `like`, an old
-- `unstar` as `clear`.
CREATE TABLE pick_journal_next (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  frame_id TEXT NOT NULL REFERENCES frames (id),
  thread_id TEXT NOT NULL REFERENCES threads (id),
  action TEXT NOT NULL CHECK (action IN ('like', 'dislike', 'clear', 'trash', 'restore', 'comment', 'purge')),
  author TEXT NOT NULL,
  at TEXT NOT NULL,
  comment TEXT,
  CHECK (action = 'comment' OR comment IS NULL)
) STRICT;
INSERT INTO pick_journal_next (seq, frame_id, thread_id, action, author, at, comment)
  SELECT seq, frame_id, thread_id,
    CASE action WHEN 'star' THEN 'like' WHEN 'unstar' THEN 'clear' ELSE action END,
    author, at, comment
  FROM pick_journal ORDER BY seq;
-- The counter goes on from the old one, not from the largest row left: a deleted project takes its newest entries
-- along, and an agent's cursor (`picks.list` `sinceSeq`) may already be past every remaining `seq`.
INSERT INTO sqlite_sequence (name, seq)
  SELECT 'pick_journal_next', seq FROM sqlite_sequence
  WHERE name = 'pick_journal' AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'pick_journal_next');
UPDATE sqlite_sequence
  SET seq = max(seq, coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'pick_journal'), 0))
  WHERE name = 'pick_journal_next';
DROP TABLE pick_journal;
ALTER TABLE pick_journal_next RENAME TO pick_journal;
CREATE INDEX pick_journal_by_thread ON pick_journal (thread_id, seq);
