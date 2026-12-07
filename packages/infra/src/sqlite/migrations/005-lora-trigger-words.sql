-- The user's own trigger words per LoRA, keyed by the catalog name (the
-- path relative to its loras folder, any letter case). `words` is a JSON array of strings.
-- No row means "show the words the file's own metadata declares, if any".
CREATE TABLE lora_trigger_words (
  name TEXT PRIMARY KEY COLLATE NOCASE,
  words TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
