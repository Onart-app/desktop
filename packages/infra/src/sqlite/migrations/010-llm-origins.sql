-- Where a GGUF file of the «LLM» catalog came from: the Hugging Face repo, the commit it was
-- downloaded at, its path in the repo, its role (a model or a vision projector), the quant label (empty for a
-- projector) and, for a model, the sha256 of the projector it was paired with. Keyed by the file's sha256, so a renamed
-- or moved copy keeps its origin; a file with no row here is «покладено вручну».
-- The two files the lead placed by hand before the catalog (models/llm/Qwen3.5-4B-Q6_K.gguf and mmproj-F16.gguf, both
-- unsloth/Qwen3.5-4B-GGUF @ e87f1764) are seeded; they match a row only by their hash.
CREATE TABLE llm_origins (
  sha256 TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  revision TEXT NOT NULL,
  path TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('model', 'projector')),
  quant TEXT NOT NULL,
  pair_sha256 TEXT
) STRICT;

INSERT INTO llm_origins (sha256, repo, revision, path, role, quant, pair_sha256) VALUES
  ('fdedd781c9ce676ab66b018ca247ff78e8a33c98098a822c1e2d5075e7718f66', 'unsloth/Qwen3.5-4B-GGUF',
   'e87f176479d0855a907a41277aca2f8ee7a09523', 'Qwen3.5-4B-Q6_K.gguf', 'model', 'Q6_K',
   'cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864'),
  ('cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864', 'unsloth/Qwen3.5-4B-GGUF',
   'e87f176479d0855a907a41277aca2f8ee7a09523', 'mmproj-F16.gguf', 'projector', '', NULL);
