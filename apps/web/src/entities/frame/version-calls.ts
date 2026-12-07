import { cardIdOf, isMainFrame } from '@onart/contracts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** A version put in the trash, and whether it was its card's main (putting it back makes it main again). */
export interface RemovedVersion {
  id: FrameId;
  /** It is the card's main: putting it back makes it main again (the studio passed the main on when it went). */
  main: boolean;
}

/**
 * The versions among `frames` as the history keeps them to bring them back: a frame that is a version of a card other than its own (an
 * edit, a detail, a procedure) with whether it was main. A frame that is its own card needs no `setMain` after a restore.
 */
export function removedOf(frames: readonly Frame[]): RemovedVersion[] {
  return frames.map((frame) => ({
    id: frame.id,
    main: isMainFrame(frame) && cardIdOf(frame) !== frame.id,
  }));
}

/** Puts each of `ids` in the trash alone (`versionOnly`): a card's main passes on, and a card whose last version goes goes as a card. */
export async function trashVersions(client: StudioClient, ids: readonly FrameId[]): Promise<void> {
  await client.frames.trash({ ids: [...ids], versionOnly: true });
}

/**
 * Brings versions back from the trash (`frames.restore`) into their cards, and makes main again each that was main when it went.
 * A failure rethrows: the caller decides what it says.
 */
export async function bringBackVersions(
  client: StudioClient,
  versions: readonly RemovedVersion[],
): Promise<void> {
  await client.frames.restore({ ids: versions.map((version) => version.id) });
  for (const version of versions) {
    if (version.main) {
      await client.frames.setMain({ id: version.id });
    }
  }
}
