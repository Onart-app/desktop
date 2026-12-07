import { AppError, MAX_FRAMES_PER_CALL } from '@onart/contracts';

import { liesIn, trashedFrames } from './trashed-frames.ts';

import type { PlaceList } from './ports.ts';
import type { StorageCount } from './storage-count.ts';
import type { FrameRepository, PurgeFrames } from '../../frames/index.ts';
import type { Clock } from '../../system/index.ts';
import type { Frame, FrameId, StorageEmptied, TrashAfterDays } from '@onart/contracts';

/** A day, in milliseconds. */
export const DAY_MS = 86_400_000;

/** What {@link makeTrashActs} needs. */
export interface TrashActsDeps {
  readonly frames: Pick<FrameRepository, 'list'>;
  /** The frames' own purge as the router calls it (guarded while the gallery moves): the one way a frame is deleted for good. */
  readonly purge: PurgeFrames;
  /** The places now: a trashed frame lying in a read-only one is never purged. */
  readonly places: PlaceList;
  readonly count: Pick<StorageCount, 'places' | 'recount'>;
  readonly clock: Clock;
  /** A frame the purge could not delete (its file is locked, its project is gone); it stays in the trash and the rest goes on. */
  readonly onError: (error: unknown, frame: FrameId) => void;
}

/** What a check of the period purged. */
export interface SweepReport {
  /** The frames deleted for good. */
  readonly purged: number;
  /** The trash's bytes before and after, as counted; `undefined` when the trash had not been counted. */
  readonly bytes: number | undefined;
}

/** The two acts that delete trashed frames for good. */
export interface TrashActs {
  /** Deletes every trashed frame through the purge, then counts the trashes again in the background. @throws {AppError} `CONFLICT` (`moving`) while the gallery moves. */
  emptyTrash(): Promise<StorageEmptied>;
  /**
   * Deletes the frames that entered the trash more than `days` ago (`null`: nothing, never), then counts the trashes again. A frame with
   * no time on its row is never deleted. @throws {AppError} `CONFLICT` (`moving`) while the gallery moves.
   */
  sweep(days: TrashAfterDays): Promise<SweepReport>;
}

/** Whether a purge refused because the gallery is moving: every other call would be refused alike. */
const isMoving = (error: unknown): boolean =>
  error instanceof AppError && error.code === 'CONFLICT' && error.details?.reason === 'moving';

/** The ids in slices the purge takes in one call. */
const slices = (ids: readonly FrameId[]): FrameId[][] => {
  const found: FrameId[][] = [];
  for (let at = 0; at < ids.length; at += MAX_FRAMES_PER_CALL) {
    found.push(ids.slice(at, at + MAX_FRAMES_PER_CALL));
  }
  return found;
};

/**
 * Builds the acts that empty the trash. Both go through the frames' own purge, so every proof it makes of a path before a file goes
 * stands; a call the purge refuses as a whole (one frame a job reads, a drive that is gone) is halved until the frame that is
 * refused is alone, so the others still go and that one stays. No frame that lies in a read-only place is ever sent to the purge.
 */
export const makeTrashActs = (deps: TrashActsDeps): TrashActs => {
  /** The ids the purge deleted for good of `ids`; a call it refuses is halved, a frame refused alone is left and heard. */
  const purgeSome = async (ids: readonly FrameId[]): Promise<number> => {
    const [first] = ids;
    if (first === undefined) {
      return 0;
    }
    try {
      return (await deps.purge({ ids: [...ids] })).purged;
    } catch (error) {
      if (isMoving(error)) {
        throw error;
      }
      if (ids.length === 1) {
        deps.onError(error, first);
        return 0;
      }
      const half = Math.ceil(ids.length / 2);
      return (await purgeSome(ids.slice(0, half))) + (await purgeSome(ids.slice(half)));
    }
  };

  /**
   * Purges `chosen` of the trash that lies outside the read-only places; the trashes are counted again after a purge, waited for only
   * when `awaitCount` (the daily check reads the bytes after; a call of the user's answers at once, the count may stand behind a long walk).
   */
  const purgeFrom = async (
    chosen: (frame: Frame) => boolean,
    awaitCount: boolean,
  ): Promise<number> => {
    const readOnly = (await deps.places()).filter((spec) => spec.readOnly).map((spec) => spec.path);
    const ids = trashedFrames(deps.frames)
      .filter((frame) => chosen(frame) && !liesIn(frame, readOnly))
      .map((frame) => frame.id);
    let purged = 0;
    try {
      for (const slice of slices(ids)) {
        purged += await purgeSome(slice);
      }
    } finally {
      if (purged > 0) {
        const counted = deps.count.recount(['trash']); // never rejects
        if (awaitCount) {
          await counted;
        }
      }
    }
    return purged;
  };

  const trashBytes = (): number | undefined => {
    const trash = deps.count.places().filter((place) => place.kind === 'trash');
    return trash.some((place) => place.bytes === null)
      ? undefined
      : trash.reduce((total, place) => total + (place.bytes ?? 0), 0);
  };

  return {
    emptyTrash: async () => {
      const purged = await purgeFrom(() => true, false);
      return { purged, left: trashedFrames(deps.frames).length };
    },
    sweep: async (days) => {
      if (days === null) {
        return { purged: 0, bytes: undefined };
      }
      const before = trashBytes();
      const cutoff = deps.clock.now().getTime() - days * DAY_MS;
      const purged = await purgeFrom(
        (frame) => frame.trashedAt !== undefined && frame.trashedAt < cutoff,
        true,
      );
      const after = trashBytes();
      return {
        purged,
        bytes:
          before === undefined || after === undefined ? undefined : Math.max(0, before - after),
      };
    },
  };
};
