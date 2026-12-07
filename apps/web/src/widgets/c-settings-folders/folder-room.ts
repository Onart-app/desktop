import { formatGb } from '../../shared/lib/index.ts';
import { freeLabel } from './folders-view.ts';

import type { FolderRoom } from './folders-view.ts';
import type { FoldersStatus, GalleryRoom } from '@onart/contracts';

/**
 * The one seam for the weight of a folder and the free room on its drive, which the section shows at rest and the move ask shows
 * beside its answers: the studio's answer (`settings.folders`' entry, or `gallery.room`) as the view reads it. Before it arrives,
 * or when the studio cannot tell, nothing is known; the move ask then falls back to the count of projects.
 */
export function folderRoom(answer: GalleryRoom | undefined): FolderRoom {
  return { bytes: answer?.bytes ?? null, free: answer?.free ?? null };
}

/**
 * What lies in the Onart folder and the room on its drive, from the weights of the models folder and the engine's: the sum of both,
 * unknown while either is; undefined before the studio has answered.
 */
export function rootRoom(answer: FoldersStatus | undefined): GalleryRoom | undefined {
  if (answer?.models === undefined) {
    return undefined;
  }
  const { models, engine } = answer;
  const bytes = models.bytes === null || engine.bytes === null ? null : models.bytes + engine.bytes;
  return { bytes, free: models.free };
}

/** The facts under a folder's row at rest: «4,2GB» of what lies in it and «Вільно 120GB» on its drive, as far as they are known. */
export function restFacts(answer: GalleryRoom | undefined): string[] {
  const room = folderRoom(answer);
  return [room.bytes === null ? null : formatGb(room.bytes), freeLabel(room)].filter(
    (part) => part !== null,
  );
}
