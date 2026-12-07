import type { HubRepoClient } from './ports.ts';
import type { Clock, Timers } from '../../system/index.ts';

/** The filler's manners: when it must wait, and how it tells the world something changed. */
export interface FillerPacing<K extends string = string> {
  /** Waits out any pause and the rate floor; false when the filler was stopped meanwhile. */
  gate(): Promise<boolean>;
  /** Nothing is fetched before `until` (epoch ms). */
  pause(until: number): void;
  /**
   * Says the data of repo `repo` under `key` changed (a model, or the one list of a catalog): `onChanged` fires at once the first
   * time, then at most every `throttleMs`, with every repo that changed since it last fired.
   */
  changed(key: K, repo: string): void;
  /** Wakes every sleeper and drops the pending notification. */
  stop(): void;
}

/** What `makeFillerPacing` needs. */
export interface FillerPacingDeps<K extends string = string> {
  client: Pick<HubRepoClient, 'rate'>;
  clock: Clock;
  timers: Timers;
  /** The pause starts when fewer calls than this are left in HF's rate window. */
  floor: number;
  throttleMs: number;
  onChanged: (key: K, repos: readonly string[]) => void;
}

/** Builds the pacing: a shared pause, the rate floor, and the throttled change notice. */
export function makeFillerPacing<K extends string>(deps: FillerPacingDeps<K>): FillerPacing<K> {
  const sleepers = new Set<() => void>();
  const dirty = new Map<K, Set<string>>();
  let pausedUntil = 0;
  let stopped = false;
  let lastFired = Number.NEGATIVE_INFINITY;
  let cancelTimer: (() => void) | undefined;

  const flush = (): void => {
    cancelTimer = undefined;
    lastFired = deps.clock.now().getTime();
    const changes = [...dirty];
    dirty.clear();
    for (const [key, repos] of changes) {
      deps.onChanged(key, [...repos]);
    }
  };

  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const wake = (): void => {
        cancel();
        sleepers.delete(wake);
        resolve();
      };
      const cancel = deps.timers.after(ms, wake);
      sleepers.add(wake);
    });

  return {
    gate: async () => {
      while (!stopped) {
        const now = deps.clock.now().getTime();
        const rate = deps.client.rate();
        const low =
          rate.remaining !== undefined && rate.remaining < deps.floor ? (rate.resetAt ?? 0) : 0;
        const until = Math.max(pausedUntil, low);
        if (until <= now) {
          return true;
        }
        await sleep(until - now);
      }
      return false;
    },
    pause: (until) => {
      pausedUntil = Math.max(pausedUntil, until);
    },
    changed: (key, repo) => {
      const repos = dirty.get(key) ?? new Set<string>();
      repos.add(repo);
      dirty.set(key, repos);
      if (cancelTimer !== undefined || stopped) {
        return;
      }
      const wait = lastFired + deps.throttleMs - deps.clock.now().getTime();
      if (wait <= 0) {
        flush();
      } else {
        cancelTimer = deps.timers.after(wait, flush);
      }
    },
    stop: () => {
      stopped = true;
      cancelTimer?.();
      cancelTimer = undefined;
      for (const wake of [...sleepers]) {
        wake();
      }
    },
  };
}
