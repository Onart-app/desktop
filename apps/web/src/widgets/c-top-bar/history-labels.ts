import { w } from '../../shared/i18n/index.ts';
import { FrameIdSchema } from '@onart/contracts';

import {
  actStateOf,
  clockText,
  dayClockText,
  deadReasonOf,
  firstKeys,
  nextRedo,
  shortcutKeys,
} from '../../shared/lib/index.ts';

import type { FrameId } from '@onart/contracts';
import type { ActEntry, ActMark, Keycaps } from '../../shared/lib/index.ts';
import type { IconName } from '../../shared/ui/index.ts';

/** The words of the action history's list: the head (also the icon's tooltip), the empty line, the head's «Застосувати» with its tooltip, and the three buttons. */
export const HISTORY_WORDS = {
  get title() {
    return w().web.widgets.cTopBar.history.title;
  },
  get empty() {
    return w().web.widgets.cTopBar.history.empty;
  },
  get apply() {
    return w().common.apply;
  },
  get applyTip() {
    return w().web.widgets.cTopBar.history.applyTip;
  },
  get clear() {
    return w().common.clear;
  },
  get rollBack() {
    return w().web.widgets.cTopBar.history.rollBack;
  },
  get bringAll() {
    return w().web.widgets.cTopBar.history.bringAll;
  },
  get bringBack() {
    return w().web.widgets.cTopBar.history.bringBack;
  },
} as const;

/** The icon of an act's mark: what a row with no frame to show wears in its left padding. */
const MARK_ICONS: Readonly<Record<ActMark, IconName>> = {
  rename: 'rename',
  pin: 'pin',
  project: 'project-add',
  collection: 'collection',
  workspace: 'workspace-shapes',
  look: 'workspace-look',
  profile: 'profile-standard',
  generate: 'generate',
  prompt: 'prompt-write',
  setting: 'settings',
  area: 'edit-area',
  llm: 'llm',
  version: 'versions',
  restore: 'restore',
  base: 'edit',
  refs: 'ref-add',
  detach: 'close',
  params: 'params-apply',
  describe: 'describe',
  replace: 'prompt-replace',
  download: 'install',
  memory: 'memory-auto',
  queue: 'queue',
  order: 'order-first',
  preset: 'prompt-library',
  folder: 'folders',
  trash: 'trash',
};

/** The button in the right box of a row: where it takes the journal, its icon and its tooltip. */
export interface HistoryButton {
  /** The row whose state the button walks the journal to (`goTo`); null is the state before every row. */
  target: string | null;
  icon: IconName;
  label: string;
  /** The key that does the same step from the keyboard, or undefined. */
  kbd: Keycaps | undefined;
}

/** What one row of the list draws: two boxes, the left one the act and its time, the right one its button. */
export interface HistoryRowView {
  /** The row's id in the history. */
  key: string;
  /** What the act was: one line. */
  text: string;
  /** When: «14:02». */
  time: string;
  /** How many times in a row the same words came (a notification); the row draws «×3» before its time from two on. Absent on an act. */
  count?: number;
  /** The act is rolled back (grey): its words are dimmed. */
  undone: boolean;
  /** The act can never flip again: the row is dim and its right box holds the quiet mark. */
  dead: boolean;
  /** The newest row in effect: where the journal stands. */
  boundary: boolean;
  /** The button of the right box; null on a dead row (its mark). */
  button: HistoryButton | null;
  /** The left box's tooltip as lines: the label, a dead row's reason, what the act was about, the day and the clock. */
  tip: string[][];
  /** What a tap on the left box says on a touch screen, where a tooltip does not reach: the detail and the date, a short fact with no label. */
  tipText: string;
  /** A dead row's reason alone: its mark's hint, and what a tap on the mark says. */
  reason: string;
  /** A mark that hangs in the row's left padding where a thumbnail does, for a row with no picture (`danger`: the alert's red; red never colours text). */
  lead?: { icon: IconName; danger?: boolean };
  /** The frame whose thumbnail hangs in the row's left padding (a finished job's frame, an act's first frame); absent or null on a row without one. */
  thumb?: FrameId | null;
  /** The words run on over as many lines as they need (a notification says its whole message), not cut to one line. */
  wrap?: true;
}

/** What the popover draws: the empty line or the rows, newest first. */
export interface HistoryView {
  empty: boolean;
  /** A grey (rolled back) row exists: the head's «Застосувати» shows only then. */
  grey: boolean;
  rows: HistoryRowView[];
  /** The row the focus opens on: the boundary, or with no row in effect the oldest grey row (the one Ctrl+Shift+Z brings back); null when there is none. */
  initial: string | null;
}

/** Where the journal stands, read once from the rows. */
interface Stand {
  /** The state of each row at `now`. */
  states: readonly ReturnType<typeof actStateOf>[];
  /** The newest row in effect; -1 when none is. */
  boundary: number;
  /** The row Ctrl+Shift+Z brings back. */
  stepForward: string | undefined;
}

function standOf(rows: readonly ActEntry[], now: number): Stand {
  const states = rows.map((row) => actStateOf(row, now));
  return {
    states,
    boundary: states.lastIndexOf('done'),
    stepForward: nextRedo(rows)?.id,
  };
}

/**
 * The button of row `at`, which is not dead. A row in effect rolls back to and including itself: it walks to the nearest `done` row
 * below it (null when there is none; row 0 has no row below, and `lastIndexOf` with a negative `fromIndex` would search from the end),
 * so a dead row is stepped over. A grey row brings back to itself, the newest one «all».
 */
function buttonOf(stand: Stand, rows: readonly ActEntry[], at: number): HistoryButton {
  const id = rows[at]?.id ?? null;
  if (stand.states[at] === 'undone') {
    return {
      target: id,
      icon: 'redo',
      label: at === rows.length - 1 ? HISTORY_WORDS.bringAll : HISTORY_WORDS.bringBack,
      // the redo shortcut lists Ctrl+Y too; the hint shows the first, Ctrl+Shift+Z, alone
      kbd: id === stand.stepForward ? firstKeys(shortcutKeys('window.act-redo')) : undefined,
    };
  }
  const below = at > 0 ? stand.states.lastIndexOf('done', at - 1) : -1;
  return {
    target: below < 0 ? null : (rows[below]?.id ?? null),
    icon: 'revert',
    label: HISTORY_WORDS.rollBack,
    // Ctrl+Z undoes the newest row in effect, the step of that row's own button
    kbd: at === stand.boundary ? shortcutKeys('window.act-undo') : undefined,
  };
}

/** The tooltip of a row's left box, as the lines of `c-tooltip`: the label, a dead row's reason, `detail`, the day with the clock. */
function tipOf(row: ActEntry, reason: string): string[][] {
  return [
    [row.label],
    ...(reason === '' ? [] : [[reason]]),
    ...(row.detail === undefined || row.detail === '' ? [] : [[row.detail]]),
    [dayClockText(row.at)],
  ];
}

/** The frame whose thumbnail an act's row shows: the first frame the act is about, or null for an act with none. */
function thumbOf(row: ActEntry): FrameId | null {
  const parsed = FrameIdSchema.safeParse(row.frames?.[0]);
  return parsed.success ? parsed.data : null;
}

/**
 * The icon of an act's row: its mark's, or the picture's for a framed act with none, or none for an act with neither. A framed row draws the
 * thumbnail first and this icon only while the thumbnail does not resolve, so no row's slot stands empty.
 */
function leadOf(row: ActEntry): { lead: { icon: IconName } } | undefined {
  if (row.mark !== undefined) {
    return { lead: { icon: MARK_ICONS[row.mark] } };
  }
  return thumbOf(row) === null ? undefined : { lead: { icon: 'image' } };
}

/** What a tap on a row says on a touch screen: only what the row does not show, its detail and the day with the clock, joined by a comma. */
function tapOf(row: ActEntry): string {
  return [row.detail, dayClockText(row.at)]
    .filter((part) => part !== undefined && part !== '')
    .join(', ');
}

/**
 * The list as the popover draws it: `rows` is the history, oldest first, at `now` (a `done` row whose
 * hold ended is already dead). The view is newest first. Each row has a left box (the act and its time, a tooltip) and a right box: `revert`
 * on a row in effect (it rolls the journal back to and including that row), `redo` on a grey row (it brings the journal back to that row),
 * and a dead row's quiet mark. With no acts the view is empty.
 */
export function historyView(rows: readonly ActEntry[], now: number): HistoryView {
  if (rows.length === 0) {
    return { empty: true, grey: false, rows: [], initial: null };
  }
  const stand = standOf(rows, now);
  const made = rows.map((row, at): HistoryRowView => {
    const state = stand.states[at];
    const dead = state === 'dead';
    const reason = deadReasonOf(row, now) ?? '';
    return {
      key: row.id,
      text: row.label,
      time: clockText(row.at),
      undone: state === 'undone',
      dead,
      boundary: at === stand.boundary,
      button: dead ? null : buttonOf(stand, rows, at),
      tip: tipOf(row, reason),
      tipText: tapOf(row),
      reason,
      thumb: thumbOf(row),
      ...leadOf(row),
    };
  });
  return {
    empty: false,
    grey: stand.stepForward !== undefined,
    rows: made.reverse(),
    initial: rows[stand.boundary]?.id ?? stand.stepForward ?? null,
  };
}
