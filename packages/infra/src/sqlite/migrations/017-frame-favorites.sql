-- «Обране»: `favorite` is a frame's own mark, apart from its vote; 0 = not in «Обране». Like `vote` and
-- `comment` it lives in the index, not in the frame's JSON (`data`). The partial index serves the workspace-wide list.
ALTER TABLE frames ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1));
CREATE INDEX frames_by_favorite ON frames (project_id) WHERE favorite = 1;
