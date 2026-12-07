import { cardIdOf } from '@onart/contracts';

import type { CardId, FrameId, Job } from '@onart/contracts';

/** What the gallery's data says of a frame that matters here: its card, and whether it stands (an active one). */
interface StandingFrame {
  id: FrameId;
  cardId?: CardId | undefined;
  status: string;
}

/** The jobs of a card in the making, apart from the work on cards that stand. */
export interface SplitJobs {
  /** The jobs that draw as pending tiles: those with no card, and those of a request's own card with no frame of it in the data yet. */
  tiled: Job[];
  /** Work on the tile of a card that stands (`routeWork`). */
  work: Job[];
  /** Work on a card none of the frames holds (a procedure's job on a frame whose page is not loaded): drawn from the job, in a group of the card's own. */
  beyond: Job[];
}

/**
 * Splits `jobs` by where the gallery draws them. A job with no card is a pending tile of its own; so is a job of a request's own card
 * (`Job.batch`) while none of `frames` is of that card (the tile opens in the viewer); once the card's first frame stands, its
 * remaining seeds are work on that frame's tile. Any other job of a card that does not stand is `beyond`.
 */
export function splitCardJobs(jobs: readonly Job[], frames: readonly StandingFrame[]): SplitJobs {
  const standing = new Set(
    frames.filter((frame) => frame.status === 'active').map((frame) => cardIdOf(frame)),
  );
  const tiled = (job: Job): boolean =>
    job.cardId === undefined || (job.batch === true && !standing.has(job.cardId));
  const beyond = (job: Job): boolean =>
    !tiled(job) && job.cardId !== undefined && !standing.has(job.cardId);
  return {
    tiled: jobs.filter(tiled),
    work: jobs.filter((job) => !tiled(job) && !beyond(job)),
    beyond: jobs.filter(beyond),
  };
}
