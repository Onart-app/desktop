import type { UpdateView } from '../../entities/update/index.ts';
import type { w } from '../../shared/i18n/index.ts';
import type { UpdateAct, UpdateWait } from '@onart/contracts';

/** The words of the row. */
type Text = ReturnType<typeof w>['web']['widgets']['cSettingsUpdate'];

/** What a line is made from: the act in its state, the version it installs, the one that runs, the fetch's percent and the words. */
interface Made<S extends UpdateAct['state']> {
  readonly act: Extract<UpdateAct, { state: S }>;
  readonly next: string;
  readonly running: string;
  readonly percent: number;
  /** The frames the studio holds (the one that runs and those that wait). */
  readonly frames: number;
  readonly text: Text;
}

/**
 * What the update waits for, in words, joined with commas. A running frame and the frames that wait are one hold, said as a count of frames
 * (never a frame's id); the count is at least one while the studio's status says one holds the update.
 */
const holdsOf = (holds: readonly UpdateWait[], frames: number, text: Text): string => {
  const words: string[] = [];
  for (const hold of holds) {
    const word =
      hold.kind === 'job' || hold.kind === 'queue'
        ? text.holds.frames(Math.max(1, frames))
        : text.holds[hold.kind];
    if (!words.includes(word)) {
      words.push(word);
    }
  }
  return words.join(', ');
};

/** The line of each state of the act but the one at rest. */
const LINES: {
  readonly [S in Exclude<UpdateAct['state'], 'idle'>]: (made: Made<S>) => string;
} = {
  waiting: ({ act, next, frames, text }) =>
    act.holds.length === 0
      ? text.act.preparing(next)
      : text.act.waiting(next, holdsOf(act.holds, frames, text)),
  downloading: ({ next, percent, text }) => text.act.downloading(next, percent),
  verifying: ({ next, text }) => text.act.verifying(next),
  keeping: ({ running, percent, text }) => text.act.keeping(running, percent),
  copying: ({ text }) => text.act.copying,
  stopping: ({ next, text }) => text.act.stopping(next),
  failed: ({ act, text }) => text.act.failed(text.failures[act.reason]),
  updated: ({ act, text }) => text.act.updated(act.to),
};

/**
 * The row's one description line while the update is under way (or has just ended), or undefined while it is at rest and the row says
 * what the check found. `running` is the version that runs now; the one the update installs is the newer release the view holds; `frames` is how many the queue holds.
 */
export const actLine = (
  view: UpdateView,
  running: string,
  frames: number,
  text: Text,
): string | undefined => {
  const { act } = view;
  if (act.state === 'idle') {
    return undefined;
  }
  const line = LINES[act.state] as (made: Made<UpdateAct['state']>) => string;
  return line({
    act,
    next: view.available?.version ?? '',
    running,
    percent: view.percent ?? 0,
    frames,
    text,
  });
};
