import { STORAGE_KINDS } from '@onart/contracts';

import { driveGroups, kindTotals, toPlace } from '../domain/usage.ts';
import { runCount } from './count-run.ts';
import { makeDriveRooms } from './drive-rooms.ts';
import { itemsOf } from './storage-items.ts';

import type { CountDeps, CountState } from './count-run.ts';
import type { DriveProbe } from './ports.ts';
import type { Timers } from '../../system/index.ts';
import type { StorageKind, StoragePlace, StorageUsage } from '@onart/contracts';

/** How long a change waits for others before the count it asks for starts: a burst of acts is one count. */
export const STORAGE_SETTLE_MS = 2_000;

/** What {@link makeStorageCount} needs. */
export interface StorageCountDeps extends CountDeps {
  readonly drives: DriveProbe;
  readonly timers: Timers;
}

/** The disk usage kept in the studio: one snapshot, counted again in the background. */
export interface StorageCount {
  /** The places as counted so far (no drive's room): what an act reads before and after it. */
  places(): StoragePlace[];
  /**
   * The usage now: the places as last counted, each kind's total and each drive's room (read at the call, the last one read for a drive
   * that does not answer in time) with Onart's bytes on it, and the rows cut from them and the catalogs' files as the last count read
   * them (the catalogs are read inside the count, never here). It never waits for a walk.
   */
  usage(): Promise<StorageUsage>;
  /** Counts the places of `kinds` (all when absent) again, one folder at a time, and tells `storage.changed`; ends when the count has. Never rejects. */
  recount(kinds?: readonly StorageKind[]): Promise<void>;
  /** Asks for a count of `kinds` once the burst of changes has settled (`STORAGE_SETTLE_MS`). */
  changed(kinds: readonly StorageKind[]): void;
  /** Counts everything in the background (the studio is ready); nothing waits for it. */
  start(): void;
  /** Stops the count that runs and waits for it. */
  stop(): Promise<void>;
}

/**
 * The disk usage: the studio's places (listed afresh at each count), each walked by the `DiskWalker`, kept as one snapshot with
 * the time each figure was measured. A count runs one folder at a time in the background, off the GPU lane and off the request
 * path; a folder past its time bound is marked `counting` with what was counted so far, never zero. Nothing here writes: the
 * walker only reads, so a read-only root stays untouched.
 */
export const makeStorageCount = (deps: StorageCountDeps): StorageCount => {
  const state: CountState = { figures: new Map(), stopping: new AbortController() };
  const asked = new Set<StorageKind>();
  let lane: Promise<void> = Promise.resolve();
  let running = 0;
  let cancelSettle: (() => void) | undefined;
  const roomOf = makeDriveRooms(deps.drives, deps.timers);

  const places = (): StoragePlace[] =>
    [...state.figures.values()]
      .map(toPlace)
      .sort((a, b) => STORAGE_KINDS.indexOf(a.kind) - STORAGE_KINDS.indexOf(b.kind));

  /** A count the changes asked for waits on the lane, not begun: changes after it join it (it reads `asked` as it begins). */
  let queued = false;

  /** Queues a count of the kinds `due` gives when it begins (all when it gives none). */
  const enqueue = (due: () => readonly StorageKind[] | undefined): Promise<void> => {
    running += 1;
    lane = lane
      .then(() => (state.stopping.signal.aborted ? undefined : runCount(deps, state, due())))
      .catch(deps.onError) // a count that failed must not stop the next one
      .finally(() => {
        running -= 1;
      });
    return lane;
  };

  const recount = (kinds?: readonly StorageKind[]): Promise<void> => enqueue(() => kinds);

  const usage = async (): Promise<StorageUsage> => {
    const all = places();
    const drives = await Promise.all(
      driveGroups(all).map(async ({ probePath, ...group }) => {
        const room = await roomOf(group.drive, probePath);
        return {
          ...group,
          totalBytes: room?.totalBytes ?? null,
          freeBytes: room?.freeBytes ?? null,
        };
      }),
    );
    const times = all.flatMap((place) => (place.measuredAt === null ? [] : [place.measuredAt]));
    return {
      measuredAt: times.length === 0 ? null : times.reduce((a, b) => (a > b ? a : b)),
      counting: running > 0 || all.some((place) => place.state === 'counting'),
      kinds: kindTotals(all),
      drives,
      places: all,
      items: itemsOf(state.figures.values(), state.files),
    };
  };

  return {
    places,
    usage,
    recount,
    changed: (kinds) => {
      for (const kind of kinds) {
        asked.add(kind);
      }
      cancelSettle ??= deps.timers.after(STORAGE_SETTLE_MS, () => {
        cancelSettle = undefined;
        // the lane holds one asked count at most, however long a walk takes and however many changes come meanwhile
        if (queued || asked.size === 0) {
          return;
        }
        queued = true;
        void enqueue(() => {
          queued = false;
          const due = [...asked];
          asked.clear();
          return due;
        });
      });
    },
    start: () => {
      void recount();
    },
    stop: async () => {
      cancelSettle?.();
      cancelSettle = undefined;
      state.stopping.abort();
      await lane;
    },
  };
};
