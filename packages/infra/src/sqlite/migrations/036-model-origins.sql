-- Which image-model files (a diffusion checkpoint, a text encoder, a VAE, a post-processing model) the studio itself downloaded: the file's
-- sha256 and its path under the models folder, written when a download lands and ended when the studio removes the file. One row per file;
-- a file with no row here was placed by hand and no uninstall or delete of ours takes it for ours.
CREATE TABLE model_origins (
  sha256 TEXT NOT NULL,
  path TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  PRIMARY KEY (sha256, path)
) STRICT;
