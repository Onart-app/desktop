import type { EnginePreview } from '../../engines/index.ts';
import type { Clock } from '../../system/index.ts';
import type { JobId } from '@onart/contracts';

/** The shortest gap between two previews of one job that are kept (a leading-edge throttle). */
export const PREVIEW_MIN_GAP_MS = 500;

/** The latest preview of a job as the route serves it: its picture and the revision it got. */
export interface LivePreview extends EnginePreview {
  /** From a counter shared by all jobs and never reused, so a retry of a job gets new URLs. */
  readonly revision: number;
}

/**
 * The studio's live previews: the latest preview of each running job, in memory
 * only. The bytes never reach the job tracker, the event store or the disk; `JobProgress.preview`
 * carries just the revision, and the route `GET /jobs/<id>/preview` serves `get`.
 */
export interface LivePreviews {
  /**
   * Offers a preview of `jobId`. Kept only if `PREVIEW_MIN_GAP_MS` have passed since that job's last
   * kept one (the first is always kept; no timers, a refused preview is simply lost). Returns the new
   * revision when kept, else `undefined`.
   */
  offer(jobId: JobId, preview: EnginePreview): number | undefined;
  /** The latest kept preview of the job, or undefined. */
  get(jobId: JobId): LivePreview | undefined;
  /** Forgets the job's preview and its throttle, whatever way the job ended (or is retried). */
  drop(jobId: JobId): void;
}

interface Entry {
  readonly preview: LivePreview;
  readonly at: number;
}

/**
 * Builds the in-memory store. The revision counter is shared by all jobs and only grows, so a revision
 * never names two different pictures.
 */
export const makeLivePreviews = (clock: Clock): LivePreviews => {
  const entries = new Map<JobId, Entry>();
  let revision = 0;
  return {
    offer: (jobId, preview) => {
      const now = clock.now().getTime();
      const last = entries.get(jobId);
      if (last !== undefined && now - last.at < PREVIEW_MIN_GAP_MS) {
        return undefined;
      }
      revision += 1;
      entries.set(jobId, { preview: { ...preview, revision }, at: now });
      return revision;
    },
    get: (jobId) => entries.get(jobId)?.preview,
    drop: (jobId) => {
      entries.delete(jobId);
    },
  };
};
