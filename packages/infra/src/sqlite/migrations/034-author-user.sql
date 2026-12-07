-- The user's own author value was stored as `lead`; it is `user` now. Every row keeps its meaning: a user's row stays a user's, an
-- agent's (`agent:<name>`) is not touched. The author columns change by value; the JSON a row keeps whole (a frame's record, an
-- event's payload, a turn's request, a job's resolved input) changes at its `author` key, written with or without a space after the
-- colon. A string a person typed cannot match: inside a JSON string its quotes are escaped.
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
