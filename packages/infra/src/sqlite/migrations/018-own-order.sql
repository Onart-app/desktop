-- The user's own order: an integer `position`, higher first, per project for its frames and per
-- workspace for its projects. Both start as today's order, so nothing on screen moves: a frame's position is its row id (a
-- frame moved to another project kept its row id, so every project reads the same), and the projects take 1..n per workspace
-- in the order `projects.list` gave them (the pinned by pin time then id, the rest by last activity, then creation, then id),
-- the first of them highest.
ALTER TABLE frames ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
UPDATE frames SET position = rowid;
CREATE INDEX frames_by_position ON frames (project_id, status, position);

ALTER TABLE projects ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
WITH activity AS (
  SELECT p.id, p.workspace_id, p.pinned_at, p.created_at,
         CASE WHEN t.newest > p.created_at THEN t.newest ELSE p.created_at END AS active_at
    FROM projects p
    LEFT JOIN (SELECT project_id, MAX(created_at) AS newest FROM turns GROUP BY project_id) t ON t.project_id = p.id
), ranked AS (
  SELECT id,
         COUNT(*) OVER (PARTITION BY workspace_id)
           - ROW_NUMBER() OVER (
               PARTITION BY workspace_id
               ORDER BY pinned_at IS NULL, pinned_at ASC,
                        CASE WHEN pinned_at IS NULL THEN active_at END DESC,
                        CASE WHEN pinned_at IS NULL THEN created_at END DESC,
                        id ASC)
           + 1 AS place
    FROM activity
)
UPDATE projects SET position = (SELECT place FROM ranked WHERE ranked.id = projects.id);
