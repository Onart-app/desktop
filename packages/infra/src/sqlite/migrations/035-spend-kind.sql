-- What a paid call was for: a frame of a cloud image model (`image`, every row so far) or a call of the assistant on a priced language-model
-- server (`assistant`). Each kind has its own monthly limit and its own sum; the record stays append-only.
ALTER TABLE spend_entries ADD COLUMN kind TEXT NOT NULL DEFAULT 'image' CHECK (kind IN ('image', 'assistant'));
