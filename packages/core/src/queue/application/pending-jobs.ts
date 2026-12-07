import type { Candidate } from '../domain/scheduling.ts';
import type { JobId } from '@onart/contracts';

/** The jobs waiting for the GPU lane, some of them flagged as waiting for VRAM. */
export interface PendingJobs {
  readonly add: (candidate: Candidate) => void;
  /** Removes a job (it starts, is cancelled or swept); returns it, or undefined if absent. */
  readonly remove: (id: JobId) => Candidate | undefined;
  readonly has: (id: JobId) => boolean;
  readonly candidates: () => Candidate[];
  /** Flags a job as `waiting_gpu`; true when it was not flagged before. */
  readonly markWaiting: (id: JobId) => boolean;
  /** How many jobs wait, and how many of those wait for VRAM. */
  readonly counts: () => { queued: number; waitingGpu: number };
  /** Empties the list; returns what was in it. */
  readonly clear: () => Candidate[];
}

/** Builds the empty list. */
export const makePendingJobs = (): PendingJobs => {
  const jobs = new Map<JobId, Candidate>();
  const waiting = new Set<JobId>();
  return {
    add: (candidate) => {
      jobs.set(candidate.id, candidate);
      waiting.delete(candidate.id);
    },
    remove: (id) => {
      const candidate = jobs.get(id);
      jobs.delete(id);
      waiting.delete(id);
      return candidate;
    },
    has: (id) => jobs.has(id),
    candidates: () => [...jobs.values()],
    markWaiting: (id) => {
      const fresh = jobs.has(id) && !waiting.has(id);
      if (jobs.has(id)) {
        waiting.add(id);
      }
      return fresh;
    },
    counts: () => ({ queued: jobs.size - waiting.size, waitingGpu: waiting.size }),
    clear: () => {
      const all = [...jobs.values()];
      jobs.clear();
      waiting.clear();
      return all;
    },
  };
};
