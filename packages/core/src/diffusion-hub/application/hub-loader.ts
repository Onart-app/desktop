import { LOCAL_READ_REV } from '@onart/contracts';

import { makeHubRepoLoader, readmeAtCommit } from '../../hub/index.ts';
import {
  GGUF_HEAD_BYTES,
  kindOfName,
  readLocalGguf,
  readLocalHeader,
} from '../../template-catalog/index.ts';

import type { DiffusionHubCache, DiffusionHubClient } from './hub-ports.ts';
import type { HubRepoLoader, HubRepoRaw } from '../../hub/index.ts';
import type { Clock } from '../../system/index.ts';
import type { LocalRead } from '@onart/contracts';

/** Repo details, READMEs and file headers: the hub kit's loader with this catalog's header rule. */
export type DiffusionRepoLoader = HubRepoLoader<HubRepoRaw, LocalRead>;

/** What `makeDiffusionLoader` needs. */
export interface DiffusionLoaderDeps {
  client: DiffusionHubClient;
  cache: DiffusionHubCache;
  clock: Clock;
  /** Aborts the requests of a stopping studio. */
  signal?: AbortSignal | undefined;
  /** The retry time given to a failure that names none; a minute by default. */
  retryMs?: number | undefined;
}

/**
 * What a file's head says of it, as the rules of his own files read it: a safetensors file's JSON header, or a GGUF's head (its tensor infos
 * go through the same signature reader). The description of a repo is its README at its commit.
 */
export function makeDiffusionLoader(deps: DiffusionLoaderDeps): DiffusionRepoLoader {
  const { client } = deps;
  return makeHubRepoLoader({
    ...deps,
    header: {
      read: async ({ id, revision, path }, signal) =>
        kindOfName(path) === 'gguf'
          ? readLocalGguf(
              await client.rangeBytes(id, revision, path, 0, GGUF_HEAD_BYTES - 1, signal),
            )
          : readLocalHeader(await client.header(id, revision, path, signal)),
      unreadable: () => ({ kind: 'unreadable', rev: LOCAL_READ_REV }),
    },
    description: readmeAtCommit,
  });
}
