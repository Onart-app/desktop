-- Where a downloaded LoRA came from: the Hugging Face repo, the pinned commit, the file's path in
-- the repo, the label the panel shows, the trigger words the card, README or widget examples gave and which of them
-- it was, the licence and the marks. Keyed by the file's sha256, so a renamed or moved copy keeps its origin; the
-- lead's own trigger words stay in `lora_trigger_words`, so "forget" still works. `trigger_words` is a JSON array.
-- `downloaded_at` is epoch milliseconds.
CREATE TABLE lora_origins (
  sha256 TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  revision TEXT NOT NULL,
  path TEXT NOT NULL,
  label TEXT NOT NULL,
  trigger_words TEXT NOT NULL,
  trigger_source TEXT CHECK (trigger_source IN ('card', 'readme', 'examples')),
  license TEXT,
  nsfw INTEGER NOT NULL CHECK (nsfw IN (0, 1)),
  kind TEXT NOT NULL CHECK (kind IN ('image', 'edit')),
  downloaded_at INTEGER NOT NULL
) STRICT;
