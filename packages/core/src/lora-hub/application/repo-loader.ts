import { makeHubRepoLoader, readmeAtCommit } from '../../hub/index.ts';
import { parseLoraHeader } from '../../loras/index.ts';

import type { HubLoadedRepo, HubRepoLoader, HubRepoRaw } from '../../hub/index.ts';
import type { HubClient, LoraHubCache } from './ports.ts';
import type { HeaderRead } from '../../loras/index.ts';
import type { Clock } from '../../system/index.ts';

/** A repo's detail with how fresh it is. */
export type LoadedRepo = HubLoadedRepo<HubRepoRaw>;

/** Repo details, READMEs and file headers: the hub kit's loader with LoRA's header rule. */
export type RepoLoader = HubRepoLoader<HubRepoRaw, HeaderRead>;

/** What `makeRepoLoader` needs. */
export interface RepoLoaderDeps {
  client: HubClient;
  cache: LoraHubCache;
  clock: Clock;
  /** Aborts the requests of a stopping studio. */
  signal?: AbortSignal;
  /** The retry time given to a failure that names none; a minute by default. */
  retryMs?: number;
}

/** The header of a `.safetensors` file: its JSON, or why it is not a LoRA's. */
async function readHeader(
  client: HubClient,
  input: { id: string; revision: string; path: string },
  signal: AbortSignal | undefined,
): Promise<HeaderRead> {
  const header = parseLoraHeader(await client.header(input.id, input.revision, input.path, signal));
  return header === undefined ? { error: 'Not a LoRA: the header lists no tensors' } : { header };
}

/** Builds the loader over its ports: the description is the repo's README at its commit. */
export function makeRepoLoader(deps: RepoLoaderDeps): RepoLoader {
  return makeHubRepoLoader({
    ...deps,
    header: {
      read: (input, signal) => readHeader(deps.client, input, signal),
      unreadable: (reason) => ({
        error:
          reason === 'too-large' ? 'Not a LoRA: the header is too large' : 'Not a safetensors file',
      }),
    },
    description: readmeAtCommit,
  });
}
