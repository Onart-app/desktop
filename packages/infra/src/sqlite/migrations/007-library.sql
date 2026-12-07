-- The user's library: saved quality profiles per model, and saved prompt / negative
-- presets (chips in the SPA). `values_json` is the profile's values as JSON (contracts'
-- ProfileValues). A preset's `position` orders its kind's chips (1, 2, …). The seven built-in
-- negative presets (docs/mockup/negative-presets.md, names in Ukrainian, text in English) are
-- ordinary editable rows: deleting one does not bring it back, because this runs once.
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  name TEXT NOT NULL,
  values_json TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX profiles_by_model ON profiles (model);

CREATE TABLE presets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('prompt', 'negative')),
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  builtin INTEGER NOT NULL CHECK (builtin IN (0, 1)),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX presets_by_kind ON presets (kind, position);

INSERT INTO presets (id, kind, name, text, builtin, position, created_at) VALUES
  ('pre_nb00000001', 'negative', 'Загальне', 'blurry, low quality, jpeg artifacts, noise, banding, oversharpened, watermark, signature, logo, cropped', 1, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('pre_nb00000002', 'negative', 'Люди', 'bad anatomy, deformed hands, extra fingers, missing fingers, fused fingers, extra limbs, distorted face, asymmetric eyes, plastic skin, oversmoothed skin, uncanny expression', 1, 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('pre_nb00000003', 'negative', 'Предмети', 'warped geometry, melted edges, duplicate objects, floating objects, wrong reflections, broken perspective, low detail, dust and scratches', 1, 3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('pre_nb00000004', 'negative', 'Пейзаж', 'tilted horizon, hdr halos, oversaturated sky, cluttered foreground, blurry horizon, repeated trees, noisy sky', 1, 4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('pre_nb00000005', 'negative', 'Графіка', 'photorealistic, 3d render, noisy gradients, messy lines, extra strokes, misaligned shapes, blurry edges, uneven outlines', 1, 5, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('pre_nb00000006', 'negative', '3D', 'low poly artifacts, broken topology, z-fighting, wrong shadows, fireflies, noisy render, plastic material, clipping', 1, 6, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('pre_nb00000007', 'negative', 'Без тексту', 'text, letters, words, captions, typography, watermark, logo, signature', 1, 7, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
