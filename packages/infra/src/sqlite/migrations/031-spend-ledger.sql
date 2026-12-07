-- The spend record of the cloud models: one row per paid call a provider accepted (it gave a request id), `charged` when the frame
-- arrived, `maybe` when the call ended any other way after that. The amount is the studio's estimate (price x units when the call
-- was sent), never the provider's invoice. Append-only: the triggers refuse every change and delete, and a provider's request
-- id is written once. A month's sum is the limit's `spent`.
CREATE TABLE spend_entries (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  request_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  frame_id TEXT,
  units REAL,
  unit_price REAL,
  currency TEXT NOT NULL,
  amount REAL NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('charged', 'maybe'))
) STRICT;

CREATE INDEX spend_entries_by_at ON spend_entries (at);
CREATE UNIQUE INDEX spend_entries_by_request ON spend_entries (provider, request_id);

CREATE TRIGGER spend_entries_never_changed BEFORE UPDATE ON spend_entries
BEGIN
  SELECT RAISE(ABORT, 'a spend entry is never changed');
END;

CREATE TRIGGER spend_entries_never_deleted BEFORE DELETE ON spend_entries
BEGIN
  SELECT RAISE(ABORT, 'a spend entry is never deleted');
END;

-- What a remote job's frame was estimated to cost when it was submitted (absent for a local job or an unknown price).
ALTER TABLE jobs ADD COLUMN estimate REAL;
