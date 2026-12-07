-- A helper model may be several files in several folders (SeedVR2: a diffusion model and its VAE), so the origin of a downloaded file
-- keeps the folder under the model root it was saved to, beside the path under that folder. Every origin so far is a file of a kind's own
-- folder, which the kind names: the rows are filled from it.
ALTER TABLE helper_origins ADD COLUMN folder TEXT NOT NULL DEFAULT '';
UPDATE helper_origins SET folder = CASE kind
  WHEN 'upscaler' THEN 'upscale_models'
  WHEN 'restorer' THEN 'upscale_models'
  WHEN 'cutout' THEN 'background_removal'
  ELSE 'vae_approx'
END;
