-- Collections: named selections of frames, per workspace, kept for reuse across its projects: the favourites'
-- mechanic generalised (`favorite` is one mark per frame, a collection is a name and a list). `collection_frames` holds the frames
-- that carry a card's marks (its mains) and follows the card when its main passes to another version. A membership ends with the
-- frame's purge (the frame repository's `update`), its project's removal (project-repository.ts), the collection's removal and
-- its workspace's (collection-repository.ts, workspace-repository.ts). Additive, no rebuild.
CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, name)
) STRICT;
CREATE TABLE collection_frames (
  collection_id TEXT NOT NULL REFERENCES collections (id),
  frame_id TEXT NOT NULL REFERENCES frames (id),
  PRIMARY KEY (collection_id, frame_id)
) STRICT;
CREATE INDEX collection_frames_by_frame ON collection_frames (frame_id);
