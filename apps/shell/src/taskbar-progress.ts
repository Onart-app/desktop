/**
 * The taskbar button's progress: the window's button on the Windows taskbar shows how far the queue's work has come, also while the
 * window is minimized or hidden behind other windows. Every {@link TASKBAR_POLL_MS} the shell asks the studio for `system.status`
 * and, while a frame runs, for that job's steps; the bar fills with the spell's finished frames plus the running frame's share, is
 * held (paused) while the queue is paused, only moves while the work waits for a model or the GPU, and goes when nothing is left.
 * The studio not answering shows nothing. Everything goes through ports.
 */
import { framesOf, spellFraction } from '@onart/contracts/light';

import type { ClockPort, ShellWindow, StudioApiPort, TaskbarProgress } from './ports.ts';
import type { SystemStatus } from '@onart/contracts';

/** How often the studio is asked. */
export const TASKBAR_POLL_MS = 2000;

/**
 * The progress of a queue. `runningFraction` is the share of the running frame's steps done (0 when it counts none yet). A spell
 * counts the frames that ended against those not cancelled, so a queue cleared half way fills its bar. A call to the helper on the
 * lane alone has no end to show: the bar only moves.
 */
export const taskbarProgressOf = (
  queue: SystemStatus['queue'],
  runningFraction: number,
): TaskbarProgress => {
  const { spell } = queue;
  if (spell === null) return queue.llm.length > 0 ? 'indeterminate' : 'none';
  if (framesOf(spell) <= 0) return 'none';
  // Nothing runs and nothing has ended: the frames wait for a model to load or for the GPU.
  if (queue.running === null && spell.done + spell.failed === 0 && !queue.paused) {
    return 'indeterminate';
  }
  return { fraction: spellFraction(spell, runningFraction), paused: queue.paused };
};

/** What the button shows, as a string that changes only when the picture does (a whole percent). */
const pictureOf = (progress: TaskbarProgress): string =>
  typeof progress === 'string'
    ? progress
    : `${String(Math.round(progress.fraction * 100))}${progress.paused ? ' paused' : ''}`;

/** What the progress is made from. */
export interface TaskbarProgressDeps {
  readonly window: ShellWindow;
  readonly api: Pick<StudioApiPort, 'status' | 'jobFraction'>;
  readonly clock: ClockPort;
}

/** Starts showing the queue's progress on the window's taskbar button; returns the function that stops. */
export const startTaskbarProgress = ({ window, api, clock }: TaskbarProgressDeps): (() => void) => {
  let shown = pictureOf('none');
  /** One look at a time: a slow studio never stacks them. */
  let looking = false;
  const show = (progress: TaskbarProgress): void => {
    const picture = pictureOf(progress);
    if (picture === shown || window.isDestroyed()) return;
    shown = picture;
    window.setTaskbarProgress(progress);
  };
  const look = async (): Promise<void> => {
    const status = await api.status();
    if (status === undefined) {
      show('none');
      return;
    }
    const { running } = status.queue;
    const fraction = running === null ? 0 : ((await api.jobFraction(running)) ?? 0);
    show(taskbarProgressOf(status.queue, fraction));
  };
  return clock.every(TASKBAR_POLL_MS, () => {
    if (looking || window.isDestroyed()) return;
    looking = true;
    void look().finally(() => {
      looking = false;
    });
  });
};
