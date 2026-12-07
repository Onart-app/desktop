/** Runs a piece of work alone: the next starts when the previous has settled, however it ended. */
export type FrameLock = <T>(work: () => Promise<T>) => Promise<T>;

/**
 * Builds the lock of the frame writers: every frame action (`makeFrameActions`) and every insert that may change a card's main (a
 * job's new version, `saveFrame`) run under the same one, so a job finishing while a version's files move cannot pass the main on a
 * snapshot taken before the move. Lock order where both are taken: the target's import lock, then this one (`rules/core`).
 */
export const makeFrameLock = (): FrameLock => {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const run = last.then(work, work);
    last = run.catch(() => undefined);
    return run;
  };
};
