/**
 * The warning before something that stops the server while work would be lost: a job that runs or waits, a download
 * of models in flight, or a save of the window's own in flight. The question is asked in the window (`window-owner.ts`), and only
 * when something is in flight; a server that does not answer has nothing of its own to lose.
 */
import { queueHasWork } from '@onart/contracts/light';

import { words } from './speech.ts';

import type { SaveTally } from './downloads.ts';
import type { StudioApiPort } from './ports.ts';
import type { Question } from './window-owner.ts';

/** What the user is about to do to the server. */
export type StopAction = 'quit' | 'stop' | 'restart';

/** Whether to go ahead with a stop, after the warning; the windows' and the tray's doors share one. */
export type ConfirmStop = (action: StopAction) => Promise<boolean>;

/** The work a stop would lose, by kind. */
export interface WorkInFlight {
  /** A job runs or waits. */
  readonly queue: boolean;
  /** A download of models is queued or running. */
  readonly downloads: boolean;
  /** A save of the window is under way. */
  readonly saves: boolean;
}

/** The work in flight now: the studio's queue and downloads, and the saves the window itself runs. */
export const workInFlight = async (
  api: Pick<StudioApiPort, 'status' | 'downloads'>,
  saves: SaveTally,
): Promise<WorkInFlight> => {
  const status = await api.status();
  const downloads = status === undefined ? undefined : await api.downloads();
  return {
    queue: status !== undefined && queueHasWork(status.queue),
    downloads: (downloads ?? 0) > 0,
    saves: saves.active > 0,
  };
};

/** Whether anything is in flight. */
export const anyWork = (work: WorkInFlight): boolean => work.queue || work.downloads || work.saves;

/** What the question says for `action`: the work, then what the stop does to it. */
const wordsOf = (work: WorkInFlight, action: StopAction): Question => {
  const text = words().busyWarning;
  const things = (Object.keys(text.things) as (keyof WorkInFlight)[])
    .filter((kind) => work[kind])
    .map((kind) => text.things[kind]);
  return {
    message: text.message(things, text.consequence[action]),
    confirmLabel: text.confirm[action],
    cancelLabel: text.cancel,
  };
};

/** What {@link stopConfirmer} is made from. */
export interface StopConfirmerDeps {
  readonly api: Pick<StudioApiPort, 'status' | 'downloads'>;
  /** Asks in the window; true when the answer is to go ahead. */
  readonly ask: (question: Question) => Promise<boolean>;
  readonly saves: SaveTally;
}

/** The warning: true at once when nothing is in flight, else the user's answer to the question. */
export const stopConfirmer =
  ({ api, ask, saves }: StopConfirmerDeps): ConfirmStop =>
  async (action) => {
    const work = await workInFlight(api, saves);
    return anyWork(work) ? ask(wordsOf(work, action)) : true;
  };
