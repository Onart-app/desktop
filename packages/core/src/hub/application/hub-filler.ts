import { failureOf, reasonOf } from './failure.ts';
import { makeFillerPacing } from './filler-pacing.ts';

import type { HubFailure } from './failure.ts';
import type { FillerPacing } from './filler-pacing.ts';
import type { Cached, CachedRepo, HubRepoClient } from './ports.ts';
import type { HubRepoLoader } from './repo-loader.ts';
import type { HubRepoRaw } from '../domain/types.ts';
import type { DownloadableFile } from '../domain/files.ts';
import type { Clock, Timers } from '../../system/index.ts';

/**
 * The background reader of repo details and file headers. `K` is what a change is
 * announced under: a model id for «LoRA», one key for a catalog that has a single list.
 */
export interface HubFiller<K extends string, R extends HubRepoRaw> {
  /**
   * Hands over the repos of the view `key` shows now (a list call's rows whose detail or headers are missing): the first
   * {@link FILL_CAP} of them replace the waiting repos `key` handed over before, which leave the queue; a repo in flight finishes,
   * another key's waiting repos stay, and a repo already queued or running is not added twice. With `keep` the repos are added
   * to the view instead (an opened repo's own request), so the waiting ones stay.
   */
  enqueue(key: K, repos: readonly R[], options?: { keep?: boolean }): void;
  /** Resolves when nothing is queued or running (tests; also after `stop`). */
  settled(): Promise<void>;
  /** Aborts the requests in flight, drops the queue and resolves when the workers have ended (within about 2 s). */
  stop(): Promise<void>;
}

/** What `makeHubFiller` needs: the ports, the knobs, and the two points where catalogs differ. */
export interface HubFillerDeps<K extends string, R extends HubRepoRaw, H> {
  client: Pick<HubRepoClient<R>, 'rate'>;
  clock: Clock;
  /** For the pauses and the throttle of `onChanged`. */
  timers: Timers;
  /** Fires when cached data under `key` changed; at most once per `throttleMs`. */
  onChanged: (key: K, repos: readonly string[]) => void;
  /** Builds the catalog's loader; the filler gives it the signal that `stop` aborts. */
  loader: (signal: AbortSignal) => HubRepoLoader<R, H>;
  /** The files of a record whose headers are read, in the order they are read. */
  headerFiles: (record: CachedRepo<R>) => readonly DownloadableFile[];
  /** Repos read at once; 2. */
  concurrency?: number | undefined;
  /** The filler pauses while the calls left in HF's rate window are below this; 100. */
  floor?: number | undefined;
  /** The least time between two `onChanged` calls; 2,000 ms. */
  throttleMs?: number | undefined;
  /** The pause after an `offline` answer; one minute. */
  offlineMs?: number | undefined;
}

interface Item<K extends string, R extends HubRepoRaw> {
  readonly key: K;
  readonly repo: R;
}

/**
 * The most repos one view hands the filler. A view shows a page or two of rows; reading more than this ahead spends the rate
 * window on rows nobody looks at, and the next view replaces the rest anyway.
 */
export const FILL_CAP = 60;

/** What the workers share. */
interface FillContext<K extends string, R extends HubRepoRaw, H> {
  deps: HubFillerDeps<K, R, H>;
  loader: HubRepoLoader<R, H>;
  pacing: FillerPacing<K>;
  offlineMs: number;
}

/**
 * Pauses everyone as a failure asks (an answer of the network or the rate limit; one repo's own HTTP error pauses nobody);
 * true when the repo is done with (dropped), false when a rate limit earns a retry.
 */
function settle(pacing: FillerPacing, failure: HubFailure): boolean {
  if (failure.reason !== 'failed') {
    pacing.pause(failure.retryAt);
  }
  return failure.reason !== 'rate-limited';
}

/** The headers of the record's chosen files into the cache. False when the repo should be tried again after a rate limit. */
async function fillHeaders<K extends string, R extends HubRepoRaw, H>(
  { key, repo }: Item<K, R>,
  record: Cached<CachedRepo<R>>,
  context: FillContext<K, R, H>,
): Promise<boolean> {
  const { loader, pacing, deps } = context;
  const revision = record.data.repo.sha;
  if (revision === undefined) {
    return true;
  }
  for (const file of deps.headerFiles(record.data)) {
    if ((await loader.cachedHeader(file.sha256)) !== undefined) {
      continue;
    }
    if (!(await pacing.gate())) {
      return true;
    }
    try {
      await loader.header({ id: repo.id, revision, path: file.path, sha256: file.sha256 });
      pacing.changed(key, repo.id);
    } catch (error) {
      const failure = failureOf(error, deps.clock.now().getTime(), context.offlineMs);
      if (failure.reason !== 'failed') {
        return settle(pacing, failure);
      }
      if (reasonOf(error) === 'gated') {
        return true;
      }
      // Any other failure (an HTTP error on this file): leave it unchecked and go on with the next.
    }
  }
  return true;
}

/** Reads one repo's detail and then its headers. Returns false when the repo should be tried again later. */
async function fillRepo<K extends string, R extends HubRepoRaw, H>(
  item: Item<K, R>,
  context: FillContext<K, R, H>,
): Promise<boolean> {
  const { loader, pacing, deps, offlineMs } = context;
  if (!(await pacing.gate())) {
    return true;
  }
  const started = deps.clock.now().getTime();
  const loaded = await loader.load(item.repo.id, item.repo).then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  if ('error' in loaded) {
    return settle(pacing, failureOf(loaded.error, started, offlineMs));
  }
  const { record, fetch, fetched } = loaded.value;
  if (fetch.state !== 'fresh') {
    return settle(pacing, {
      reason: fetch.state,
      retryAt: Date.parse(fetch.retryAt ?? '') || started + offlineMs,
    });
  }
  if (fetched) {
    pacing.changed(item.key, item.repo.id);
  }
  return fillHeaders(item, record, context);
}

/** The loader, the pacing and the knobs the workers share. */
function makeContext<K extends string, R extends HubRepoRaw, H>(
  deps: HubFillerDeps<K, R, H>,
  signal: AbortSignal,
): FillContext<K, R, H> {
  return {
    deps,
    loader: deps.loader(signal),
    pacing: makeFillerPacing({
      client: deps.client,
      clock: deps.clock,
      timers: deps.timers,
      floor: deps.floor ?? 100,
      throttleMs: deps.throttleMs ?? 2_000,
      onChanged: deps.onChanged,
    }),
    offlineMs: deps.offlineMs ?? 60_000,
  };
}

/** What the filler holds of what it was asked for: the waiting repos, every repo waiting or running, and each key's latest view. */
interface Held<K extends string, R extends HubRepoRaw> {
  queue: Item<K, R>[];
  known: Set<string>;
  views: Map<K, Set<string>>;
}

/**
 * Takes the repos of `key`'s view: unless `keep`, the first {@link FILL_CAP} of them replace the repos of `key` that still wait; a repo
 * that waits or runs already is not added again.
 */
function handOver<K extends string, R extends HubRepoRaw>(
  held: Held<K, R>,
  key: K,
  repos: readonly R[],
  keep: boolean,
): void {
  const { queue, known, views } = held;
  const view = keep ? (views.get(key) ?? new Set<string>()) : new Set<string>();
  views.set(key, view);
  if (!keep) {
    for (const item of queue.splice(0)) {
      if (item.key === key) {
        known.delete(item.repo.id);
      } else {
        queue.push(item);
      }
    }
  }
  for (const repo of keep ? repos : repos.slice(0, FILL_CAP)) {
    view.add(repo.id);
    if (!known.has(repo.id)) {
      known.add(repo.id);
      queue.push({ key, repo });
    }
  }
}

/**
 * Builds the filler. For each queued repo it reads the repo's detail (sizes, LFS hashes, commit), then the headers of the
 * files the catalog chose, `concurrency` repos at a time, in the order they were queued; a key's next view drops that key's
 * waiting repos (see `enqueue`). Nothing is fetched twice (the
 * cache decides), it pauses near the rate limit and on a `rate-limited` answer until the time HF names, and it stops at
 * once on `stop`.
 */
export function makeHubFiller<K extends string, R extends HubRepoRaw, H>(
  deps: HubFillerDeps<K, R, H>,
): HubFiller<K, R> {
  const concurrency = deps.concurrency ?? 2;
  const abort = new AbortController();
  const context = makeContext(deps, abort.signal);
  const { pacing } = context;
  const queue: Item<K, R>[] = [];
  const known = new Set<string>();
  /** The repos each key's latest view wants: a rate-limited repo that left its view is not queued again. */
  const views = new Map<K, Set<string>>();
  const idle: (() => void)[] = [];
  let running = 0;
  let stopped = false;

  const finish = (): void => {
    running -= 1;
    pump();
    if (running === 0 && queue.length === 0) {
      idle.splice(0).forEach((resolve) => {
        resolve();
      });
    }
  };

  const pump = (): void => {
    while (!stopped && running < concurrency) {
      const item = queue.shift();
      if (item === undefined) {
        break;
      }
      running += 1;
      void fillRepo(item, context)
        .catch(() => true)
        .then((done) => {
          if (done || stopped || views.get(item.key)?.has(item.repo.id) !== true) {
            known.delete(item.repo.id);
            views.get(item.key)?.delete(item.repo.id);
          } else {
            queue.push(item);
          }
        })
        .finally(finish);
    }
  };

  const whenIdle = (): Promise<void> =>
    running === 0 && queue.length === 0
      ? Promise.resolve()
      : new Promise((resolve) => {
          idle.push(resolve);
        });

  return {
    enqueue: (key, repos, options) => {
      if (stopped) {
        return;
      }
      handOver({ queue, known, views }, key, repos, options?.keep === true);
      pump();
    },
    settled: whenIdle,
    stop: () => {
      stopped = true;
      queue.length = 0;
      known.clear();
      views.clear();
      abort.abort();
      pacing.stop();
      return whenIdle();
    },
  };
}
