import {
  actStateOf,
  keepLive,
  newestDone,
  newestRows,
  nextRedo,
  runFlip,
  serialQueue,
  walkStep,
} from './act-history.ts';

import type { Ref, ShallowRef } from 'vue';
import type { ActDirection, ActEntry, ActOutcome } from './act-history.ts';

/** What the flips of the journal read and write in the store: its rows, its pulse and what tells a new row was recorded. */
export interface FlipStand {
  readonly rows: ShallowRef<readonly ActEntry[]>;
  /** Counts every change of the journal; a flip that went adds one. */
  readonly pulse: Ref<number>;
  /** Changes with every row recorded: a flip or a walk that sees it change knows the user has moved on. */
  readonly recorded: () => number;
  /** How many rows the journal keeps now. */
  readonly depth: () => number;
  /** The group the keys' undo may not leave (the area mode's visit), or null while nothing fences it. */
  readonly fence: () => string | null;
}

/** The ways the boundary of the journal moves, each one task of the serial queue. */
export interface Flips {
  flipLatest: (direction: ActDirection, only?: string) => Promise<ActOutcome>;
  goTo: (id: string | null) => Promise<ActOutcome>;
  cancelFromToast: (id: string) => Promise<ActOutcome>;
  /** Runs `work` as one task of the queue: a flip pressed meanwhile waits for it and then meets the row it recorded. */
  hold: <T>(work: () => Promise<T>) => Promise<T>;
}

const NONE: ActOutcome = { kind: 'none' };

/** How a flip began, for the rows it leaves: a new act was recorded `moved`; a toast's own cancel `alone`; the ids `known` then; the journal's `depth`. */
interface Began {
  moved: boolean;
  alone: boolean;
  known: ReadonlySet<string>;
  depth: number;
}

/**
 * The rows after `entry` flipped and `outcome` came of it. An `undo` made `alone`, or with a new act recorded meanwhile, takes its
 * row out (the act is rolled back and must not stand grey under rows that came after it); a `redo` whose row the new act's cut took
 * comes back `done` just before the first row recorded since, its act standing in effect; any other flip updates its row.
 */
function afterFlip(
  current: readonly ActEntry[],
  entry: ActEntry,
  outcome: Extract<ActOutcome, { kind: 'done' | 'dead' }>,
  began: Began,
): readonly ActEntry[] {
  const live = current.find((row) => row.id === entry.id);
  if (outcome.kind === 'done' && outcome.direction === 'undo' && (began.alone || began.moved)) {
    return current.filter((row) => row.id !== entry.id);
  }
  if (
    outcome.kind === 'done' &&
    outcome.direction === 'redo' &&
    began.moved &&
    live === undefined
  ) {
    const at = current.findIndex((row) => !began.known.has(row.id));
    const back = at < 0 ? current.length : at;
    return newestRows(
      [...current.slice(0, back), outcome.entry, ...current.slice(back)],
      began.depth,
    );
  }
  const next = keepLive(outcome.entry, live);
  return current.map((row) => (row.id === next.id ? next : row));
}

/**
 * The flips of the action history: one step of the boundary (`flipLatest`), a walk to a row (`goTo`) and a toast's own
 * cancel (`cancelFromToast`). They run one at a time in the order they came, and read their rows when their turn comes, never when the
 * press was made. The store (`act-store.ts`) owns the rows; this holds the rules of moving the boundary over them.
 */
export function createFlips(stand: FlipStand): Flips {
  const { rows, pulse } = stand;
  const serial = serialQueue();
  const rowOf = (id: string): ActEntry | undefined => rows.value.find((row) => row.id === id);

  /**
   * Flips one row (inside a task of the serial queue): `release` once when the flip starts, then `runFlip`, then the rows as `afterFlip`
   * leaves them.
   */
  async function flipRow(
    entry: ActEntry,
    direction: ActDirection,
    alone = false,
  ): Promise<ActOutcome> {
    const began = stand.recorded();
    const known = new Set(rows.value.map((row) => row.id));
    const now = Date.now();
    if (actStateOf(entry, now) === (direction === 'undo' ? 'done' : 'undone')) {
      entry.release?.();
    }
    const outcome = await runFlip(entry, direction, now);
    if (outcome.kind === 'none' || outcome.kind === 'failed') {
      return outcome;
    }
    rows.value = afterFlip(rows.value, entry, outcome, {
      moved: stand.recorded() !== began,
      alone,
      known,
      depth: stand.depth(),
    });
    if (outcome.kind === 'done') {
      pulse.value += 1;
    }
    return outcome;
  }

  /**
   * One step of the boundary, at its turn: `undo` takes the newest `done` row, `redo` the oldest `undone` one. `only` makes the step go
   * only if it is that row (a toast's button). While a fence stands an `undo` takes only a row of the fenced group: past the group's
   * first row it answers `none` (the list's `goTo` is not fenced).
   */
  function flipLatest(direction: ActDirection, only?: string): Promise<ActOutcome> {
    return serial.run(async () => {
      const entry =
        direction === 'undo' ? newestDone(rows.value, Date.now()) : nextRedo(rows.value);
      const fence = stand.fence();
      if (
        entry === undefined ||
        (only !== undefined && entry.id !== only) ||
        (direction === 'undo' && fence !== null && entry.group !== fence)
      ) {
        return NONE;
      }
      return flipRow(entry, direction);
    });
  }

  /**
   * Walks the boundary to the state right after row `id` (`null`: the base, before every row) as ONE task, one flip at a time. It ends
   * when the target is gone, when nothing is left to flip, or when an act was recorded since the call (the user has moved on and their act
   * already cut the tail). A dead row is stepped over; a passing failure stops the walk and is the answer. Otherwise the answer is the
   * last flip that went, or `none`.
   */
  function goTo(id: string | null): Promise<ActOutcome> {
    const began = stand.recorded();
    return serial.run(async () => {
      let last = NONE;
      for (;;) {
        const at = id === null ? -1 : rows.value.findIndex((row) => row.id === id);
        const lost = stand.recorded() !== began || (id !== null && at < 0);
        const step = lost ? undefined : walkStep(rows.value, at, Date.now());
        if (step === undefined) {
          return last;
        }
        const outcome = await flipRow(step.entry, step.direction);
        if (outcome.kind === 'failed') {
          return outcome;
        }
        if (outcome.kind === 'done') {
          last = outcome;
        }
      }
    });
  }

  /**
   * A toast's own «Скасувати»: the boundary row is an ordinary `undo` step (it can come back by the keys); a `done` row below the boundary
   * (the toast of an older act still on screen) is undone alone and its row taken out of the list, the newer rows staying done, so two
   * toasts never undo each other's act. Any other state: `none`.
   */
  function cancelFromToast(id: string): Promise<ActOutcome> {
    return serial.run(async () => {
      const entry = rowOf(id);
      if (entry?.state !== 'done') {
        return NONE;
      }
      return flipRow(entry, 'undo', newestDone(rows.value, Date.now())?.id !== id);
    });
  }

  return { flipLatest, goTo, cancelFromToast, hold: (work) => serial.run(work) };
}
