import type { JobRepository } from './ports.ts';
import type { Scheduler } from './scheduler.ts';
import type { JobId, QueueClearResult, Turn, TurnId } from '@onart/contracts';

/** What `makeClearQueue` needs. */
export interface ClearQueueDeps {
  jobs: Pick<JobRepository, 'findById'>;
  /** The turn store (threads' `TurnRepository` fits); only the lookup by id is used. */
  turns: { findById(id: TurnId): Turn | undefined };
  scheduler: Pick<Scheduler, 'cancelPending'>;
}

/** Answers `queue.clear`; `keep` names jobs to leave waiting (the other side's: a window clears its own side only). */
export type ClearQueue = (keep?: (id: JobId) => boolean) => Promise<QueueClearResult>;

/**
 * Builds the `queue.clear` use case: the scheduler cancels every job that has not started in one step
 * (the running one keeps going), and the answer gives the undo what it resubmits: per generation turn that lost
 * jobs, in the order the lane would have run them, its stored request and (a generation) the seeds of the cancelled
 * jobs; a post-processing turn is listed with its stored request, so the undo brings it back too.
 */
export const makeClearQueue =
  ({ jobs, turns, scheduler }: ClearQueueDeps): ClearQueue =>
  (keep) =>
    Promise.try(() => {
      const ids: JobId[] = scheduler.cancelPending(keep);
      const seedsByTurn = new Map<TurnId, number[]>();
      // the turns whose cancelled jobs made a new version of a card: their request no longer says `asVersion`
      const versionTurns = new Set<TurnId>();
      for (const id of ids) {
        const job = jobs.findById(id);
        if (job !== undefined) {
          seedsByTurn.set(job.turnId, [...(seedsByTurn.get(job.turnId) ?? []), job.seed]);
          // a batch job's card is its request's own: the undo puts its seeds back into the turn, which holds the card
          if (job.cardId !== undefined && job.batch !== true) {
            versionTurns.add(job.turnId);
          }
        }
      }
      const result: QueueClearResult['turns'] = [];
      for (const [turnId, seeds] of seedsByTurn) {
        const turn = turns.findById(turnId);
        if (turn?.kind === 'generate') {
          result.push({
            kind: 'generate',
            turnId: turn.id,
            request: turn.request,
            seeds,
            ...(versionTurns.has(turnId) ? { asVersion: true as const } : {}),
          });
        } else if (turn?.kind === 'postprocess') {
          result.push({ kind: 'postprocess', turnId: turn.id, request: turn.request });
        }
      }
      return { turns: result };
    });
