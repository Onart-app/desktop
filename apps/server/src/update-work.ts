import type { UpdateWork } from '@onart/core';
import type { QueueStatus, UpdateWait } from '@onart/contracts';

/** What the studio's work is read from. */
export interface UpdateWorkSources {
  /** The queue as the scheduler holds it now. */
  readonly queue: () => QueueStatus;
  /** How many model files are queued or downloading. */
  readonly downloads: () => number;
  /** Whether an install, update or sync of an engine works now. */
  readonly engineBusy: () => boolean;
  /** Whether the user's anonymous session lives (it holds its pictures in memory only, so a restart would end it). */
  readonly session: () => Promise<boolean>;
  /** How many submits, helper calls and session frames have been let in by the update gate and have not yet settled. */
  readonly arriving: () => number;
}

/**
 * What holds the studio's work, in the order the row names it: a frame that runs, frames that wait, a call of the assistant, a model
 * download, an engine install, the anonymous session. Empty when the studio is at rest and may be stopped.
 */
export const makeUpdateWork = (sources: UpdateWorkSources): UpdateWork => ({
  holds: async () => {
    const queue = sources.queue();
    const holds: UpdateWait[] = [];
    if (queue.running !== null) holds.push({ kind: 'job', job: queue.running });
    // a submit let in a moment ago has no job in the queue yet: it counts as a waiting one
    if (queue.queued + queue.waitingGpu + queue.waitingModel + sources.arriving() > 0) {
      holds.push({ kind: 'queue', job: null });
    }
    if (queue.llm.length > 0 || (queue.other ?? null) !== null) {
      holds.push({ kind: 'helper', job: null });
    }
    if (sources.downloads() > 0) holds.push({ kind: 'download', job: null });
    if (sources.engineBusy()) holds.push({ kind: 'engine', job: null });
    if (await sources.session()) holds.push({ kind: 'session', job: null });
    return holds;
  },
});
