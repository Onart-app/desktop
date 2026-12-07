import type { JobId, ModelId } from '@onart/contracts';

/** What the scheduler knows about a job that waits for the GPU lane. */
export interface Candidate {
  readonly id: JobId;
  /** Higher runs first (user 10, agent 5). */
  readonly priority: number;
  readonly model: ModelId;
  /** Order of arrival, kept across a retry: FIFO within a priority. */
  readonly seq: number;
  /** When the job was submitted (ms since the epoch), for the affinity age cap. */
  readonly createdAtMs: number;
}

/**
 * A job of the model already in VRAM jumps its equals only while the oldest of them has
 * waited less than this; after that FIFO wins, so a stream of one model cannot starve another.
 */
export const AFFINITY_MAX_WAIT_MS = 10 * 60_000;

/**
 * The next job for the GPU lane: the highest priority, FIFO among equals —
 * except that among equals a job of a model that is already loaded goes first, which saves a
 * model swap, unless the oldest equal has waited longer than `AFFINITY_MAX_WAIT_MS`.
 * Returns undefined for no candidates.
 */
export const pickNext = (
  candidates: readonly Candidate[],
  loaded: ReadonlySet<ModelId>,
  nowMs: number,
): Candidate | undefined => {
  const top = Math.max(...candidates.map((candidate) => candidate.priority));
  const equals = candidates
    .filter((candidate) => candidate.priority === top)
    .sort((a, b) => a.seq - b.seq);
  const oldest = equals[0];
  if (oldest === undefined) {
    return undefined;
  }
  if (nowMs - oldest.createdAtMs >= AFFINITY_MAX_WAIT_MS) {
    return oldest;
  }
  return equals.find((candidate) => loaded.has(candidate.model)) ?? oldest;
};
