import { makeLoraHashFile } from '../loras/lora-hash-file.ts';

import type { LoraHashCache } from '@onart/core';

/**
 * The hash cache of the installed models, `data/cache/llm.json`: `{ version: 1, files }` keyed by
 * lower-cased path, each `{ sizeBytes, mtimeMs, sha256 }`, the same file format and the same `LoraHashCache` shape as
 * the LoRA cache, so a model is hashed again only when its size or time changed. A missing or unreadable file is an
 * empty cache; a write goes through a temp name.
 */
export const makeLlmHashFile = (file: string): LoraHashCache => makeLoraHashFile(file);
