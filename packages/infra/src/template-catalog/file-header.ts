/**
 * The header reader of the template catalog: infra's anonymous `makeHfClient` reads a safetensors file's JSON header by an HTTP
 * `Range` (a few KB, never the weights). A header never changes for a hash, so a readable one is kept by the file's sha256 for the
 * life of the process: the catalog asks about the same few dozen VAE files at every refresh.
 */
import { makeHfClient } from '../hub/hf-client.ts';

import type { FileHeaderReader } from '@onart/core';

/** A reader over Hugging Face; `fetchImpl` is for tests. A failed read is not kept, so the next refresh asks again. */
export function makeFileHeaderReader(fetchImpl: typeof fetch = fetch): FileHeaderReader {
  const client = makeHfClient({ fetch: fetchImpl });
  const kept = new Map<string, unknown>();
  return async ({ repo, revision, path, sha256 }) => {
    if (kept.has(sha256)) {
      return kept.get(sha256);
    }
    const header = await client.header(repo, revision, path);
    kept.set(sha256, header);
    return header;
  };
}
