import { makeHubFiller as makeKitFiller } from '../../hub/index.ts';
import { classifyGguf } from '../domain/files.ts';
import { headerCandidate } from '../domain/quants.ts';
import { makeLlmRepoLoader } from './repo-loader.ts';

import type { LlmHubCache, LlmHubClient, LlmRepoRaw } from './ports.ts';
import type { Clock, Timers } from '../../system/index.ts';
import type { GgufHeader } from '@onart/contracts';

/** The key the shared pacing batches change notices under: the hub has one list, so one key. */
const LIST = 'llm';

/** The background reader of repo details and GGUF headers (the hub kit's filler). */
export interface LlmHubFiller {
  /** Hands over the repos of the list's view (whose detail or header is missing), as the kit's filler takes them; `keep` adds an opened repo without dropping the waiting ones. */
  enqueue(repos: readonly LlmRepoRaw[], options?: { keep?: boolean }): void;
  /** Resolves when nothing is queued or running (tests; also after `stop`). */
  settled(): Promise<void>;
  /** Aborts the requests in flight, drops the queue and resolves when the workers have ended (within about 2 s). */
  stop(): Promise<void>;
}

/** What `makeLlmHubFiller` needs. */
export interface LlmHubFillerDeps {
  client: LlmHubClient;
  cache: LlmHubCache;
  clock: Clock;
  /** For the pauses and the throttle of `onChanged`. */
  timers: Timers;
  /** Fires when cached data of `repos` changed; at most once per `throttleMs`. */
  onChanged: (repos: readonly string[]) => void;
  /** Repos read at once; 2. */
  concurrency?: number;
  /** The filler pauses while the calls left in HF's rate window are below this; 100. */
  floor?: number;
  /** The least time between two `onChanged` calls; 2,000 ms. */
  throttleMs?: number;
  /** The pause after an `offline` answer; one minute. */
  offlineMs?: number;
}

/**
 * Builds the filler: the hub kit's, reading the header of each repo's recommended-or-smallest quant by Range, in the order
 * the repos were queued (the shortlist first). The READMEs and pictures wait for a card to open.
 */
export function makeLlmHubFiller(deps: LlmHubFillerDeps): LlmHubFiller {
  const filler = makeKitFiller<typeof LIST, LlmRepoRaw, GgufHeader>({
    ...deps,
    onChanged: (_key, repos) => {
      deps.onChanged(repos);
    },
    loader: (signal) => makeLlmRepoLoader({ ...deps, signal }),
    headerFiles: (record) => {
      const file = headerCandidate(classifyGguf(record.repo.siblings).models);
      return file === undefined ? [] : [file];
    },
  });
  return {
    ...filler,
    enqueue: (repos, options) => {
      filler.enqueue(LIST, repos, options);
    },
  };
}
