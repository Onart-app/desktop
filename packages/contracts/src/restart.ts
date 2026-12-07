/**
 * When the studio's backend may be restarted: the one owner of the refusals, read by `onart restart` and by the
 * studio's own restart command. A restart stops the process and with it a job that runs, a download that streams and the work the user has
 * not saved, so it waits for none of them.
 */

/** What decides whether the backend may be restarted. */
export interface RestartState {
  /** The lane has work (`queueHasWork`): a job runs or waits, or a helper call holds it. */
  readonly busy: boolean;
  /** Files queued or downloading, of the three catalogs (`models.downloads`). */
  readonly downloads: number;
  /** The user has work open that a stop would delete. Absent when the caller cannot tell (the studio refuses a stop itself). */
  readonly unsaved?: boolean;
}

/**
 * The reasons a restart is refused, empty when it may go. The wording is the same for every reader: it names no kind of unsaved
 * work, which an agent must not learn.
 */
export const restartRefusals = (state: RestartState): string[] => [
  ...(state.busy ? ['a job runs or waits for the lane'] : []),
  ...(state.downloads > 0 ? [`${String(state.downloads)} download(s) are queued or running`] : []),
  ...(state.unsaved === true ? ['the user has unsaved work open in the studio'] : []),
];
