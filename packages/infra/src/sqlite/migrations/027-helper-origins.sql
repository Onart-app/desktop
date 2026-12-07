-- Where a helper model (an upscaler, a cut-out model or a preview decoder) the studio downloaded came from: its kind, the path under
-- the kind's folder, its size, the catalog that listed it and the address it was fetched from. Keyed by the file's sha256, so a renamed
-- or moved copy is still the studio's own; a file with no row here (and no pinned hash) is «покладено вручну» and no delete touches it.
CREATE TABLE helper_origins (
  sha256 TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('preview-decoder', 'cutout', 'upscaler')),
  file TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('seed', 'openmodeldb', 'huggingface', 'github', 'local')),
  url TEXT NOT NULL
) STRICT;
