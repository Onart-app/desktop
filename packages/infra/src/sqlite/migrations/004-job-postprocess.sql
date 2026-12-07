-- Post-processing jobs: the procedure and its source image as JSON, NULL for
-- a generation job. The job's `resolved` holds the parameters its child frame records.
ALTER TABLE jobs ADD COLUMN postprocess TEXT;
