import { HfRepoIdSchema } from '@onart/contracts';

import { makeHubRepoLoader } from '../../hub/index.ts';
import { readGgufHeader } from '../../llm-runtime/index.ts';

import type { HubRepoLoader } from '../../hub/index.ts';
import type { LlmHubCache, LlmHubClient, LlmRepoRaw } from './ports.ts';
import type { Clock } from '../../system/index.ts';
import type { GgufHeader } from '@onart/contracts';

/** The first read of a header: the metadata of nearly every model fits in 64 KiB. */
const HEADER_FIRST = 65_535;
/** The second read, when the first ended inside the metadata (a large tokenizer-less vocabulary list, say). */
const HEADER_SECOND = 262_143;

/** Repo details, descriptions and file headers: the hub kit's loader with the LLM catalog's header and description rules. */
export type LlmRepoLoader = HubRepoLoader<LlmRepoRaw, GgufHeader>;

/** What `makeLlmRepoLoader` needs. */
export interface LlmRepoLoaderDeps {
  client: LlmHubClient;
  cache: LlmHubCache;
  clock: Clock;
  /** Aborts the requests of a stopping studio. */
  signal?: AbortSignal;
  /** The retry time given to a failure that names none; a minute by default. */
  retryMs?: number;
}

/** The base model of a card when it names a usable repo id. */
function baseOf(repo: LlmRepoRaw): string | undefined {
  return repo.baseModel !== undefined && HfRepoIdSchema.safeParse(repo.baseModel).success
    ? repo.baseModel
    : undefined;
}

/** The bytes `0..to` of a file, parsed. */
async function readRange(
  client: LlmHubClient,
  input: { id: string; revision: string; path: string },
  to: number,
  signal: AbortSignal | undefined,
): Promise<{ header: GgufHeader; full: boolean }> {
  const bytes = await client.rangeBytes(input.id, input.revision, input.path, 0, to, signal);
  return { header: readGgufHeader(bytes), full: bytes.length > to };
}

/** A file's GGUF header: the first 64 KiB, and 256 KiB when the first ended inside the metadata. */
async function readHeader(
  client: LlmHubClient,
  input: { id: string; revision: string; path: string },
  signal: AbortSignal | undefined,
): Promise<GgufHeader> {
  const first = await readRange(client, input, HEADER_FIRST, signal);
  return !('complete' in first.header) || first.header.complete || !first.full
    ? first.header
    : (await readRange(client, input, HEADER_SECOND, signal)).header;
}

/**
 * Builds the loader over its ports. The description is the base model's README when the card names one (`main`), else
 * the repo's own at its commit; it is cached under `<sha>@<base>`.
 */
export function makeLlmRepoLoader(deps: LlmRepoLoaderDeps): LlmRepoLoader {
  return makeHubRepoLoader({
    ...deps,
    header: {
      read: (input, signal) => readHeader(deps.client, input, signal),
      unreadable: () => ({ complete: false }),
    },
    description: (repo, id) => {
      if (repo.sha === undefined) {
        return undefined;
      }
      const own = { repo: id, revision: repo.sha };
      const base = baseOf(repo);
      return base === undefined
        ? { key: repo.sha, sources: [own] }
        : { key: `${repo.sha}@${base}`, sources: [{ repo: base, revision: 'main' }, own] };
    },
  });
}
