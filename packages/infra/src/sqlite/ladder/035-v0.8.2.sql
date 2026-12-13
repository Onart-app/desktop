-- Schema 035 (first released in v0.8.2), applied on top of the one before: the migration as it shipped (a paid call's kind), and a
-- call of the assistant a studio of that release recorded. A record of what shipped, never edited.
ALTER TABLE spend_entries ADD COLUMN kind TEXT NOT NULL DEFAULT 'image' CHECK (kind IN ('image', 'assistant'));
INSERT INTO schema_version (version, name, applied_at) VALUES (35, '035-spend-kind', '2026-12-08T09:00:00.000Z');

INSERT INTO spend_entries (id, at, provider, model, endpoint, request_id, job_id, frame_id, units, unit_price, currency, amount, state, kind) VALUES
  ('spd_bbbbbbbbbb', '2026-12-08T11:00:00.000Z', 'openrouter', 'language-model', 'chat', 'req-2', 'llm_bbbbbbbbbb', NULL, NULL, NULL, 'USD', 0.002, 'charged', 'assistant');
