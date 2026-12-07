-- Pinned projects and the order of «Нещодавні».
ALTER TABLE projects ADD COLUMN pinned_at TEXT;
CREATE INDEX turns_by_project ON turns (project_id, created_at);
