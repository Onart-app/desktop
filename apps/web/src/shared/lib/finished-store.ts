import { defineStore } from 'pinia';
import { useSideList } from './side-list.ts';

import type { Job, Side } from '@onart/contracts';

/** The most finished jobs the queue keeps listed: the oldest go first, so the list is bounded like the action history. */
export const FINISHED_DEPTH = 30;

/** The states of a job that count as finished work: it made its frame, took one from the cache, or failed. A cancelled job is no work. */
const FINISHED_STATES: ReadonlySet<string> = new Set(['done', 'cached', 'failed']);

/** One finished job in the queue's list. */
export interface FinishedRecord {
  /** The job as it ended (its id is the record's). */
  readonly job: Job;
  /** When this window saw it end (ms). */
  readonly at: number;
  /** The side the job belongs to (its project's workspace, never the screen's): it shows on that side only, and the session's goes when the session ends. */
  readonly side: Side;
}

/**
 * The jobs this window saw end (the page's memory: gone at a reload, nothing is written to disk), each on its own side: `rows` is
 * the shown side's, newest last, and the other side's are never listed. A record can only be removed from the list; the frame the job made
 * is never touched. The event stream feeds it (`note`); the anonymous session's records go when it ends (`dropSession`), as its history does.
 */
export const useFinishedStore = defineStore('finished-jobs', () => {
  const { all, rows, clear, dropSession } = useSideList<FinishedRecord>();

  /**
   * Records a job of `side` that ended; any other state, and a job already listed, change nothing but the listed job's state. Answers
   * whether the job has just been listed (its end is news), false for the update of a job already there. A side keeps its last
   * {@link FINISHED_DEPTH} records.
   */
  function note(job: Job, side: Side, now: number = Date.now()): boolean {
    if (!FINISHED_STATES.has(job.state)) {
      return false;
    }
    const at = all.value.findIndex((row) => row.job.id === job.id);
    if (at >= 0) {
      all.value = all.value.map((row, i) => (i === at ? { ...row, job } : row));
      return false;
    }
    const mine = [...all.value.filter((row) => row.side === side), { job, at: now, side }];
    all.value = [...all.value.filter((row) => row.side !== side), ...mine.slice(-FINISHED_DEPTH)];
    return true;
  }

  /** Removes one record. */
  function remove(id: string): void {
    all.value = all.value.filter((row) => row.job.id !== id);
  }

  return { rows, note, remove, clear, dropSession };
});
