import { providerOfRepo } from '@onart/contracts';

import { makeHubFiller as makeKitFiller } from '../../hub/index.ts';
import { loraFilesOf } from '../domain/files.ts';
import { makeRepoLoader } from './repo-loader.ts';

import type { HubFiller } from '../../hub/index.ts';
import type { HubClient, LoraHubCache } from './ports.ts';
import type { HubRepoRaw } from '../../hub/index.ts';
import type { Clock, Timers } from '../../system/index.ts';
import type { ModelId } from '@onart/contracts';

/** The background reader of repo details and file headers, announcing changes by model. */
export type LoraHubFiller = HubFiller<ModelId, HubRepoRaw>;

/** What `makeHubFiller` needs. */
export interface HubFillerDeps {
  client: HubClient;
  cache: LoraHubCache;
  clock: Clock;
  /** For the pauses and the throttle of `onChanged`. */
  timers: Timers;
  /** Fires when cached data of `repos` of `model` changed; at most once per `throttleMs`. */
  onChanged: (model: ModelId, repos: readonly string[]) => void;
  /** Repos read at once; 2. */
  concurrency?: number;
  /** Headers read per repo (its first files); 12. */
  headerCap?: number;
  /** The filler pauses while the calls left in HF's rate window are below this; 100. */
  floor?: number;
  /** The least time between two `onChanged` calls; 2,000 ms. */
  throttleMs?: number;
  /** The pause after an `offline` answer; one minute. */
  offlineMs?: number;
}

/**
 * Builds the filler: the hub kit's, reading the headers of each repo's first `headerCap` `.safetensors` files. Nothing is
 * fetched twice (the cache decides), it pauses near the rate limit and on a `rate-limited` answer until the time HF
 * names, and it stops at once on `stop`.
 */
export function makeHubFiller(deps: HubFillerDeps): LoraHubFiller {
  return makeKitFiller({
    ...deps,
    loader: (signal) => makeRepoLoader({ ...deps, signal }),
    // a Civitai file is not read before it is downloaded: its address needs the key
    headerFiles: (record) =>
      providerOfRepo(record.repo.id) === 'civitai'
        ? []
        : loraFilesOf(record.repo.siblings).slice(0, deps.headerCap ?? 12),
  });
}
