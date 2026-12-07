import { w } from '../i18n/index.ts';
import { liveWords } from './live-words.ts';
import { errorCode, refusalData } from './refusals.ts';

/**
 * The model of the action history: the user's acts as rows, each with an `undo` and a `redo`
 * that run one after the other. Everything here is plain data and pure functions; the Pinia store above it (`act-store.ts`)
 * holds the rows and the clock, and `recordAct` is the one door a row enters by.
 */

/** Where a row stands: its act is in effect (`done`), rolled back (`undone`), or can never flip again (`dead`). */
export type ActState = 'done' | 'undone' | 'dead';

/**
 * What an act is about, in one word: a row that has no frame to show hangs the icon of its mark in its place (the history's rows,
 * `widgets/c-top-bar/history-labels.ts` holds the table of icons).
 */
export type ActMark =
  | 'rename'
  | 'pin'
  | 'project'
  | 'collection'
  | 'workspace'
  | 'look'
  | 'profile'
  | 'generate'
  | 'prompt'
  | 'setting'
  | 'area'
  | 'llm'
  | 'version'
  | 'restore'
  | 'base'
  | 'refs'
  | 'detach'
  | 'params'
  | 'describe'
  | 'replace'
  | 'download'
  | 'memory'
  | 'queue'
  | 'order'
  | 'preset'
  | 'folder'
  | 'trash';

/** Which way a row flips. */
export type ActDirection = 'undo' | 'redo';

/**
 * One side of a row. It reads what stands now, writes the value the act replaced and keeps what it read for the other side (a flip
 * swaps). It returns its promise and rethrows what fails: a failed flip never shows as done (the store catches and says it).
 */
export type ActFlip = () => Promise<void> | void;

/** The words of the two ways a row flips: a toast's button and a row's. */
export const ACT_BUTTONS: Readonly<Record<ActDirection, string>> = {
  get undo() {
    return w().common.undo;
  },
  get redo() {
    return w().web.shared.lib.actHistory.redo;
  },
};

/** One row of the history. */
export interface ActEntry {
  readonly id: string;
  /** What the user sees: the toast's text. Never a prompt in the anonymous session. */
  readonly label: string;
  /** When the act was made (ms). */
  readonly at: number;
  readonly state: ActState;
  readonly undo: ActFlip;
  readonly redo: ActFlip;
  /** A server hold's end (ms): past it a `done` row is dead «Час скасування минув». */
  readonly expires?: number;
  /** An act made while the page shows the anonymous session: dropped at its end. */
  readonly session?: true;
  /** What the act was about, for the row's tooltip (a project's name, the head of a prompt); none in the anonymous session. */
  readonly detail?: string;
  /** The frames the act is about (a trash, a restore): deleting them for good kills the row (`killFramesRows`). */
  readonly frames?: readonly string[];
  /** What the act is about: the icon a row with no frame wears. */
  readonly mark?: ActMark;
  /** Why a dead row is dead: its tooltip. */
  readonly reason?: string;
  /** Takes down what the row owns (a still-unsettled toast); called once when a flip of the row starts. */
  readonly release?: () => void;
  /** What the press toast says once the act is rolled back; none reads «Скасовано — <label>». */
  readonly undone?: string;
  /**
   * The visit this row belongs to (the area mode's id): the rows of one group count as ONE row against the depth, are bounded by
   * {@link GROUP_STEPS} among themselves and fold into one row at the visit's end (`fold`).
   */
  readonly group?: string;
  /** A flip by the keys or the bar says no press toast (the history icon still pings): the rows of a stroke-by-stroke mode. */
  readonly quiet?: true;
}

/**
 * What gives a row its icon: a `mark`, the `frames` the act is about (the first one's picture), or both (the mark wins). An act with neither
 * would show no icon, so `recordAct` takes no input without one: add a mark to `ActMark` and its icon to `MARK_ICONS`
 * (`widgets/c-top-bar/history-labels.ts`) when no word fits.
 */
export type ActLead =
  | { readonly mark: ActMark; readonly frames?: readonly string[] | undefined }
  | { readonly frames: readonly string[]; readonly mark?: ActMark | undefined };

/** What a source that holds the parts of an {@link ActLead} as optional fields (a toast's options) hands on to `recordAct` as one. */
export function leadOf(source: {
  readonly mark?: ActMark | undefined;
  readonly frames?: readonly string[] | undefined;
}): ActLead {
  const { mark, frames } = source;
  return {
    ...(mark === undefined ? {} : { mark }),
    ...(frames === undefined ? {} : { frames }),
  } as ActLead;
}

/** What `recordAct` takes. */
export type ActInput = ActLead & {
  readonly label: string;
  readonly undo: ActFlip;
  readonly redo: ActFlip;
  readonly expires?: number;
  readonly release?: () => void;
  readonly detail?: string | undefined;
  /** What the press toast says once the act is rolled back, when «Скасовано — <label>» would misread it («Кадр повернуто»). */
  readonly undone?: string | undefined;
  /** The visit the row belongs to (see {@link ActEntry.group}); none for an act of its own. */
  readonly group?: string | undefined;
  /** No press toast on a flip by the keys or the bar (see {@link ActEntry.quiet}). */
  readonly quiet?: boolean | undefined;
};

/** How many rows of one group the journal keeps: the area kit's undo bound; the oldest row of a longer group leaves it. */
export const GROUP_STEPS = 100;

/** Why a row is dead, in the words of its tooltip. */
export const DEAD_REASONS = liveWords(() => w().web.shared.lib.actHistory.dead);

/**
 * What a flip throws to say the row can never flip again (an ended hold, a thing that is gone): the row goes dead with `reason`.
 * Any other failure is a passing one (in use by a job, offline): the row stays as it was.
 */
export class ActEnded extends Error {
  readonly reason: string;

  constructor(reason: string = DEAD_REASONS.gone) {
    super(reason);
    this.name = 'ActEnded';
    this.reason = reason;
  }
}

/**
 * What a flip throws to say in the user's words why it cannot go now (a job reads the frame, another item holds the text): a passing
 * failure, so the row stays as it was and the toast says `message` instead of the plain line. A flip shows no toast of its own.
 */
export class ActRefused extends Error {
  constructor(words: string) {
    super(words);
    this.name = 'ActRefused';
  }
}

/** What a toast says of a dead row: its reason and which act it is. */
export function deadRowText(reason: string, label: string): string {
  return `${reason}: ${label}`;
}

/** Why `error` kills a row: an {@link ActEnded} says its own, the studio's `NOT_FOUND` means the thing is gone; null for a passing failure. */
function deadReasonOfError(error: unknown): string | null {
  if (error instanceof ActEnded) {
    return error.reason;
  }
  return errorCode(error) === 'NOT_FOUND' || isPurgedRefusal(error) ? DEAD_REASONS.gone : null;
}

/** Whether `error` is the studio's answer to an act on a frame deleted for good: `INVALID_INPUT` with `details.status: 'purged'`. */
function isPurgedRefusal(error: unknown): boolean {
  const data = refusalData(error);
  return (
    errorCode(error) === 'INVALID_INPUT' &&
    typeof data === 'object' &&
    data !== null &&
    'status' in data &&
    data.status === 'purged'
  );
}

/** A new row from what `recordAct` took. */
export function newAct(input: ActInput, id: string, at: number, session = false): ActEntry {
  return {
    id,
    label: input.label,
    at,
    state: 'done',
    undo: input.undo,
    redo: input.redo,
    ...(input.expires === undefined ? {} : { expires: input.expires }),
    ...(session ? { session: true as const } : {}),
    ...(input.release === undefined ? {} : { release: input.release }),
    ...(input.frames === undefined ? {} : { frames: input.frames }),
    ...(input.detail === undefined || session ? {} : { detail: input.detail }),
    ...(input.undone === undefined ? {} : { undone: input.undone }),
    ...(input.mark === undefined ? {} : { mark: input.mark }),
    ...(input.group === undefined ? {} : { group: input.group }),
    ...(input.quiet === true ? { quiet: true as const } : {}),
  };
}

/** `rows` with every live row that is about one of the frames `gone` (deleted for good) dead, «Цього вже немає». */
export function killFramesRows(rows: readonly ActEntry[], gone: readonly string[]): ActEntry[] {
  const set = new Set(gone);
  return rows.map((row) =>
    row.state !== 'dead' && row.frames?.some((id) => set.has(id)) === true
      ? killAct(row, DEAD_REASONS.gone)
      : row,
  );
}

/**
 * `rows` (oldest first) without the grey ones: the rows before the oldest `undone` row, all of them when none is undone. A new act
 * takes this as its past (a dead row after that point goes with the tail; a dead row before it stays).
 */
export function cutTail(rows: readonly ActEntry[]): ActEntry[] {
  const first = rows.findIndex((row) => row.state === 'undone');
  return first < 0 ? [...rows] : rows.slice(0, first);
}

/**
 * The newest `depth` of `rows` (oldest first), a group counting as ONE row however many it holds; none for a depth of 0, which
 * `slice(-0)` would read as «all». Everything older than the row that would be the `depth + 1`-th goes.
 */
export function newestRows(rows: readonly ActEntry[], depth: number): ActEntry[] {
  if (depth <= 0) {
    return [];
  }
  const seen = new Set<string>();
  for (let at = rows.length - 1; at >= 0; at -= 1) {
    const row = rows[at];
    const unit = row?.group ?? row?.id;
    if (unit === undefined || seen.has(unit)) {
      continue;
    }
    if (seen.size === depth) {
      return rows.slice(at + 1);
    }
    seen.add(unit);
  }
  return [...rows];
}

/** `rows` (oldest first) with the oldest rows of `group` beyond {@link GROUP_STEPS} gone. */
export function boundGroup(rows: readonly ActEntry[], group: string): ActEntry[] {
  let extra = rows.filter((row) => row.group === group).length - GROUP_STEPS;
  return extra <= 0
    ? [...rows]
    : rows.filter((row) => {
        if (row.group !== group || extra <= 0) {
          return true;
        }
        extra -= 1;
        return false;
      });
}

/**
 * `rows` with the rows of `group` replaced by `into`, placed where the group's first row stood (the group's rows, grey and dead ones
 * included, go; `into` is a row in effect, so it stands among the past). Without `into` the group just goes.
 */
export function foldGroup(
  rows: readonly ActEntry[],
  group: string,
  into: ActEntry | undefined,
): ActEntry[] {
  const first = rows.findIndex((row) => row.group === group);
  const rest = rows.filter((row) => row.group !== group);
  if (first < 0 || into === undefined) {
    return rest;
  }
  // no row before `first` is the group's, so `rest` keeps all of them
  return [...rest.slice(0, first), into, ...rest.slice(first)];
}

/** How many rows of `group` are in effect at `now`. */
export function groupInForce(rows: readonly ActEntry[], group: string, now: number): number {
  return rows.filter((row) => row.group === group && actStateOf(row, now) === 'done').length;
}

/** `rows` (oldest first) with the grey ones cut and `entry` at the end; past `depth` rows the oldest go. */
export function pushAct(rows: readonly ActEntry[], entry: ActEntry, depth: number): ActEntry[] {
  return newestRows([...cutTail(rows), entry], depth);
}

/** Where a row stands at `now`: a `done` row whose hold ended is dead. */
export function actStateOf(entry: ActEntry, now: number): ActState {
  return entry.state === 'done' && entry.expires !== undefined && now >= entry.expires
    ? 'dead'
    : entry.state;
}

/** Why a row is dead at `now`, or null while it is not. */
export function deadReasonOf(entry: ActEntry, now: number): string | null {
  if (actStateOf(entry, now) !== 'dead') {
    return null;
  }
  return entry.reason ?? DEAD_REASONS.expired;
}

/** The boundary of the journal and the row `Ctrl+Z` takes: the newest row that is `done` at `now` (none: the boundary is the base). */
export function newestDone(rows: readonly ActEntry[], now: number): ActEntry | undefined {
  return rows.findLast((row) => actStateOf(row, now) === 'done');
}

/** The row `Ctrl+Shift+Z` takes: the oldest `undone` one (every undone row is newer than every done one). */
export function nextRedo(rows: readonly ActEntry[]): ActEntry | undefined {
  return rows.find((row) => row.state === 'undone');
}

/** One flip of a walk: the row and the way it goes. */
export interface WalkStep {
  readonly entry: ActEntry;
  readonly direction: ActDirection;
}

/**
 * The next flip of a walk that takes the boundary to the state right after `rows[at]` (`at` -1: the base): the newest row `done` at
 * `now` above the target goes back; when none is left, the oldest `undone` row at or below it comes back. Undefined when the boundary
 * stands there. Dead rows are never picked, so a walk steps over them.
 */
export function walkStep(rows: readonly ActEntry[], at: number, now: number): WalkStep | undefined {
  const above = rows.findLast((row, index) => index > at && actStateOf(row, now) === 'done');
  if (above !== undefined) {
    return { entry: above, direction: 'undo' };
  }
  const below = rows.find((row, index) => index <= at && row.state === 'undone');
  return below === undefined ? undefined : { entry: below, direction: 'redo' };
}

/** `entry` as a dead row. */
export function killAct(entry: ActEntry, reason: string): ActEntry {
  return { ...entry, state: 'dead', reason };
}

/** What a flip came to. */
export type ActOutcome =
  /** Nothing to flip: no such row, or it is not in the state this direction needs. */
  | { kind: 'none' }
  /** The flip ran; `entry` is the row as it stands now. */
  | { kind: 'done'; direction: ActDirection; entry: ActEntry }
  /** The row can never flip again (`reason`); its flip did not run, or it said so. */
  | { kind: 'dead'; direction: ActDirection; entry: ActEntry; reason: string }
  /** A passing failure: the row is as it was. */
  | { kind: 'failed'; direction: ActDirection; entry: ActEntry; error: unknown };

/**
 * Runs one side of `entry` and says what came of it. A row not in the state the direction needs gives `none`; a `done` row whose
 * hold ended at `now` is dead without running anything; a flip that says the thing ended (`deadReasonOfError`) kills the row, any other
 * throw leaves it as it was.
 */
export async function runFlip(
  entry: ActEntry,
  direction: ActDirection,
  now: number,
): Promise<ActOutcome> {
  const state = actStateOf(entry, now);
  if (state === 'dead' && entry.state !== 'dead') {
    const reason = DEAD_REASONS.expired;
    return { kind: 'dead', direction, entry: killAct(entry, reason), reason };
  }
  if (state !== (direction === 'undo' ? 'done' : 'undone')) {
    return { kind: 'none' };
  }
  try {
    await (direction === 'undo' ? entry.undo : entry.redo)();
  } catch (error) {
    const reason = deadReasonOfError(error);
    return reason === null
      ? { kind: 'failed', direction, entry, error }
      : { kind: 'dead', direction, entry: killAct(entry, reason), reason };
  }
  return {
    kind: 'done',
    direction,
    entry: { ...entry, state: direction === 'redo' ? 'done' : 'undone' },
  };
}

/** Runs tasks one at a time, in the order they came; a task starts at once when none is running. */
export interface SerialQueue {
  run: <T>(task: () => Promise<T>) => Promise<T>;
}

/** A {@link SerialQueue}: the flips of the history never overlap (a press during a running flip waits its turn). */
export function serialQueue(): SerialQueue {
  let pending = 0;
  let tail: Promise<void> = Promise.resolve();
  return {
    run<T>(task: () => Promise<T>): Promise<T> {
      const result = pending === 0 ? task() : tail.then(task);
      pending += 1;
      tail = result
        .then(
          () => undefined,
          () => undefined,
        )
        .then(() => {
          pending -= 1;
        });
      return result;
    },
  };
}

/**
 * `next` (a row after a flip) with the label and the hold of `live`, the row as the store holds it after the flip ran: a flip may have set
 * the hold again (a delete's redo takes a new one) or named the row anew (the panel's burst row), and the flip's result must not undo that.
 * A row that went dead while its flip ran stays dead, with its reason: nothing brings it back.
 */
export function keepLive(next: ActEntry, live: ActEntry | undefined): ActEntry {
  if (live === undefined) {
    return next;
  }
  if (live.state === 'dead') {
    return live;
  }
  return {
    ...next,
    label: live.label,
    ...(live.expires === undefined ? {} : { expires: live.expires }),
  };
}
