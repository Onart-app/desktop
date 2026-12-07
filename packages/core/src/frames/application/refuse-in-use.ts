import { AppError } from '@onart/contracts';

import type { Frame, FrameId, FramesMoveRefused } from '@onart/contracts';

/** Which of `ids` a queued, waiting or running job reads (queue's `makeFramesInUse`). */
export type FramesInUse = (ids: readonly FrameId[]) => FrameId[];

/** The check the frame actions were wired with, or one that finds none read when they were wired without. */
export const inUseOf = (deps: {
  readonly relocation?: { readonly framesInUse: FramesInUse } | undefined;
}): FramesInUse => deps.relocation?.framesInUse ?? (() => []);

/**
 * Refuses a move or a trash while a queued, waiting or running job reads one of `ids`: the file would go from under it.
 * The one check `frames.move` and `frames.trash` share.
 * @throws {AppError} `CONFLICT` (`details` `FramesMoveRefused`, the busy ids), before anything changes.
 */
export const refuseFramesInUse = (framesInUse: FramesInUse, ids: readonly FrameId[]): void => {
  const busy = framesInUse(ids);
  if (busy.length > 0) {
    const details: FramesMoveRefused = { reason: 'in-use', ids: busy };
    throw new AppError(
      'CONFLICT',
      `${String(busy.length)} frame(s) are read by a job that has not finished`,
      { details },
    );
  }
};

/**
 * {@link refuseFramesInUse} for the trashed rows among `rows` (a restore or a purge): a job that reads a trashed frame (a draft
 * keeps it as a reference, `resolve-images` accepts it) holds its path in the trash, so the file may neither be deleted nor moved.
 * @throws {AppError} `CONFLICT` (`in-use`), before anything changes.
 */
export const refuseTrashedInUse = (framesInUse: FramesInUse, rows: readonly Frame[]): void => {
  refuseFramesInUse(
    framesInUse,
    rows.filter((row) => row.status === 'trashed').map((row) => row.id),
  );
};
