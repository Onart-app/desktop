-- Schema 034 (first released in v0.8.1), applied on top of the one before: the migration as it shipped (the user's author value
-- `lead` becomes `user` in every column and record that holds one), and rows a studio of that release wrote. A record of what
-- shipped, never edited.
UPDATE turns SET author = 'user' WHERE author = 'lead';
UPDATE jobs SET author = 'user' WHERE author = 'lead';
UPDATE pick_journal SET author = 'user' WHERE author = 'lead';
UPDATE board_notes SET author = 'user' WHERE author = 'lead';

UPDATE frames
SET data = REPLACE(REPLACE(data, '"author":"lead"', '"author":"user"'), '"author": "lead"', '"author": "user"')
WHERE data LIKE '%"author":%"lead"%' OR data LIKE '%"author": "lead"%';

UPDATE events
SET data = REPLACE(REPLACE(data, '"author":"lead"', '"author":"user"'), '"author": "lead"', '"author": "user"')
WHERE data LIKE '%"author":%"lead"%' OR data LIKE '%"author": "lead"%';

UPDATE turns
SET request = REPLACE(REPLACE(request, '"author":"lead"', '"author":"user"'), '"author": "lead"', '"author": "user"')
WHERE request LIKE '%"author":%"lead"%' OR request LIKE '%"author": "lead"%';

UPDATE jobs
SET resolved = REPLACE(REPLACE(resolved, '"author":"lead"', '"author":"user"'), '"author": "lead"', '"author": "user"')
WHERE resolved LIKE '%"author":%"lead"%' OR resolved LIKE '%"author": "lead"%';
INSERT INTO schema_version (version, name, applied_at) VALUES (34, '034-author-user', '2026-12-05T09:00:00.000Z');

INSERT INTO turns (id, project_id, thread_id, author, kind, message, request, job_ids, created_at, frame_ids, about_turn_id) VALUES
  ('trn_cccccccccc', 'prj_bbbbbbbbbb', 'thr_bbbbbbbbbb', 'user', 'note', 'a note after the rename', NULL, '[]', '2026-12-05T10:00:00.000Z', NULL, NULL);
INSERT INTO pick_journal (frame_id, thread_id, action, author, at, comment) VALUES
  ('frm_0000000001', 'thr_aaaaaaaaaa', 'restore', 'user', '2026-12-05T10:05:00.000Z', NULL);
