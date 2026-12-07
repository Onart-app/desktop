import { isGenerateItem, pendingEntries, placed } from '../../entities/frame/index.ts';

import type { PendingEntry } from '../../entities/frame/index.ts';
import type {
  Job,
  JobId,
  QueueTurnProgress,
  TurnId,
  TurnListEntry,
  TurnSummary,
} from '@onart/contracts';

/** What a section needs to know about the requests: the pending tiles' request, the jobs' order and the queue's count. */
export interface TurnLookups {
  turnOf: (turnId: TurnId) => TurnSummary | undefined;
  arrivalOf: (jobId: JobId) => number;
  progressOf: (turnId: TurnId) => QueueTurnProgress | undefined;
}

/** The requests we know, for the pending tiles' shape and hint (a square and no hint for the others). */
function turnLookup(turns: readonly TurnListEntry[]): (turnId: TurnId) => TurnSummary | undefined {
  const byTurn = new Map(turns.filter(isGenerateItem).map((entry) => [entry.turn.id, entry.turn]));
  return (turnId) => byTurn.get(turnId);
}

/** Each job's place in its request, in the order the studio queued them (`turns.list` lists them so). */
function arrivalLookup(turns: readonly TurnListEntry[]): (jobId: JobId) => number {
  const byJob = new Map<JobId, number>();
  for (const entry of turns.filter(isGenerateItem)) {
    entry.jobs.forEach((job, index) => {
      byJob.set(job.id, index);
    });
  }
  return (jobId) => byJob.get(jobId) ?? 0;
}

/** The queue's count of each request, by the request. */
function progressLookup(
  turns: readonly QueueTurnProgress[],
): (turnId: TurnId) => QueueTurnProgress | undefined {
  const byTurn = new Map(turns.map((turn) => [turn.turnId, turn]));
  return (turnId) => byTurn.get(turnId);
}

/** The lookups of the loaded requests and the queue's count of them. */
export function turnLookups(
  turns: readonly TurnListEntry[],
  progress: readonly QueueTurnProgress[],
): TurnLookups {
  return {
    turnOf: turnLookup(turns),
    arrivalOf: arrivalLookup(turns),
    progressOf: progressLookup(progress),
  };
}

/** The pending tiles of `jobs`, each placed by the queue's count of its request. */
export function pendingOf(jobs: readonly Job[], key: string, lookups: TurnLookups): PendingEntry[] {
  return pendingEntries(jobs, key, lookups.turnOf, lookups.arrivalOf).map((entry) =>
    placed(entry, lookups.progressOf(entry.turnId)),
  );
}
