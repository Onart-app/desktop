-- What a downloaded LoRA's card said when the studio fetched it: the README as plain text (at most about
-- 12,000 characters) of the pinned commit, and the card's widget example prompts as a JSON array. The prompt helper
-- reads them to tell the model how the LoRA is meant to be prompted; plan 4.11 reuses the README text. `''` means
-- no card (the helper then falls back to the hub cache). Rows made before this migration keep the defaults.
ALTER TABLE lora_origins ADD COLUMN readme TEXT NOT NULL DEFAULT '';
ALTER TABLE lora_origins ADD COLUMN examples TEXT NOT NULL DEFAULT '[]';
