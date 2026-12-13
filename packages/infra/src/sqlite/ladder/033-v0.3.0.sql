-- Schema 033 (first released in v0.3.0), applied on top of the one before: the migration as it shipped, and a row a studio of that
-- release wrote with the new column. A record of what shipped, never edited.
ALTER TABLE helper_origins ADD COLUMN folder TEXT NOT NULL DEFAULT '';
UPDATE helper_origins SET folder = CASE kind
  WHEN 'upscaler' THEN 'upscale_models'
  WHEN 'restorer' THEN 'upscale_models'
  WHEN 'cutout' THEN 'background_removal'
  ELSE 'vae_approx'
END;
INSERT INTO schema_version (version, name, applied_at) VALUES (33, '033-helper-origins-folder', '2026-12-01T09:00:00.000Z');

INSERT INTO helper_origins (sha256, kind, folder, file, bytes, source, url) VALUES
  ('7777777777777777777777777777777777777777777777777777777777777777', 'cutout', 'background_removal', 'cutout.onnx', 176000000, 'huggingface', 'https://huggingface.co/example/cutout/resolve/main/cutout.onnx');
