import { reactive } from 'vue';

import type { JobId } from '@onart/contracts';

/** How many handed-over pictures are kept at most: a job that is cancelled or fails leaves its picture here, and the oldest go first. */
const HELD_MAX = 16;

/**
 * The last live pictures of jobs whose work layer has gone (`c-gallery-work` gives them away), by job, until the finished frame's tile
 * has drawn its own picture and takes them down (`dropLivePicture`). The store owns the object URLs it holds and revokes the ones it
 * drops; it is bounded by `HELD_MAX`.
 */
const held = reactive(new Map<JobId, string>());

/** Keeps `picture`, the last live preview of `job`, for the finished frame's tile. */
export function holdLivePicture(job: JobId, picture: string): void {
  dropLivePicture(job);
  held.set(job, picture);
  while (held.size > HELD_MAX) {
    const oldest = held.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    dropLivePicture(oldest);
  }
}

/** The kept picture of the job that made a frame, when there is one (reactive: a tile that mounts first sees it arrive). */
export function heldLivePicture(job: JobId | undefined): string | null {
  return job === undefined ? null : (held.get(job) ?? null);
}

/** Lets the kept picture of `job` go (the finished frame's own picture is on screen). */
export function dropLivePicture(job: JobId): void {
  const picture = held.get(job);
  if (picture !== undefined) {
    held.delete(job);
    URL.revokeObjectURL(picture);
  }
}
