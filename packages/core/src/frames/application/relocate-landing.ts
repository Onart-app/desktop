import { freePair, isCrashLeftover, withoutTrashedFrom } from './move-pair.ts';

import type { RelocationBase } from './relocate-frames.ts';
import type { CardPlace } from './ports.ts';
import type { Frame, Project, Thread, TurnId } from '@onart/contracts';

/** Where a relocated frame goes: its project, thread and turn in the target. */
export interface Place {
  readonly target: Project;
  readonly thread: Thread;
  readonly turnId: TurnId;
  /** Inserts and announces the twin turn if it is new and not yet inserted (idempotent): called once the files have moved and the row is written. */
  readonly announce: () => void;
  /** A version leaving its card for one of its own: written by the statement that writes the row, once the files have moved (a move that fails leaves the card as it was). */
  readonly card?: CardPlace | undefined;
}

/**
 * Where a relocated frame lands: a free name in the target root (starting from `baseName` when given), and its row as it will
 * be (active, in the target's thread and turn). With `adopt` a file of the target under a name no row of the target has that
 * passes `isCrashLeftover` (a move that crashed after the file moved and before the row followed) is that place, `adopted`:
 * a retry names it instead of failing on the missing source or writing the frame again as `_v2`.
 */
export const landing = async (
  base: RelocationBase,
  frame: Frame,
  place: Place,
  { baseName, adopt = false }: { baseName?: string; adopt?: boolean } = {},
) => {
  let adopted = false;
  const to = await freePair(base.files, place.target.outputRoot.win, frame, {
    taken: (candidate) => base.frames.baseNameTaken(place.target.id, candidate),
    ...(baseName === undefined ? {} : { baseName }),
    ...(adopt
      ? {
          adopt: async (image: string) => {
            adopted = await isCrashLeftover(base, frame, place.target, image);
            return adopted;
          },
        }
      : {}),
  });
  const next: Frame = {
    ...withoutTrashedFrom(frame),
    projectId: place.target.id,
    threadId: place.thread.id,
    turnId: place.turnId,
    status: 'active',
  };
  return { to, next, adopted };
};
