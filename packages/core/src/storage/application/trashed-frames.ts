import { MAX_FRAMES_PER_CALL } from '@onart/contracts';

import { isInsideFolder } from '../../processes/index.ts';

import type { FrameRepository } from '../../frames/index.ts';
import type { Frame } from '@onart/contracts';

/** Every frame in the trash, of every project (a deleted project's tombstone too), read from the index. */
export const trashedFrames = (frames: Pick<FrameRepository, 'list'>): Frame[] => {
  const found: Frame[] = [];
  let cursor: string | undefined;
  do {
    const page = frames.list({ status: 'trashed', limit: MAX_FRAMES_PER_CALL, cursor });
    found.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return found;
};

/** What a trash folder holds as rows: its trashed frames and the time the oldest of them entered the trash (epoch ms). */
export interface TrashRows {
  readonly items: number;
  readonly oldestAt: number | undefined;
}

/** Whether a frame's image or sidecar lies inside one of `folders` (Windows rules). */
export const liesIn = (frame: Frame, folders: readonly string[]): boolean =>
  folders.some(
    (folder) =>
      isInsideFolder(frame.files.image.win, folder) ||
      isInsideFolder(frame.files.sidecar.win, folder),
  );

/**
 * The rows of each trash folder: a trashed frame belongs to the first folder of `folders` its image lies inside, and to none when it
 * lies in none (the trash of a gallery folder the user has since moved is still emptied, but belongs to no place listed).
 */
export const trashRows = (
  folders: readonly string[],
  trashed: readonly Frame[],
): ReadonlyMap<string, TrashRows> => {
  const rows = new Map<string, TrashRows>();
  for (const frame of trashed) {
    const folder = folders.find((one) => isInsideFolder(frame.files.image.win, one));
    if (folder === undefined) {
      continue;
    }
    const kept = rows.get(folder);
    const at = frame.trashedAt;
    const oldest =
      at === undefined ? kept?.oldestAt : Math.min(at, kept?.oldestAt ?? Number.POSITIVE_INFINITY);
    rows.set(folder, { items: (kept?.items ?? 0) + 1, oldestAt: oldest });
  }
  return rows;
};
