import {
  AppError,
  cardIdOf,
  DOOR_REFUSAL,
  MAX_SEEDS_PER_REQUEST,
  TERMINAL_JOB_STATES,
} from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { announceJobs, insertJobs, takeCachedMains } from './store-jobs.ts';
import { answerOf, prepareSubmission } from './submit-generation.ts';

import type { SubmitGenerationDeps } from './submit-generation.ts';
import type { SubmitCaller } from './refuse-cloud.ts';
import type { GenerateTurn } from '../../threads/index.ts';
import type { VersionBase } from './version-base.ts';
import type {
  CardId,
  GenerationRequest,
  IfNotLoaded,
  Job,
  MoreFramesInput,
  SubmitResult,
  TurnId,
} from '@onart/contracts';

/** Who raises a request, as the door knows it, and what a model not in memory does (as at submit). */
export interface MoreCaller extends SubmitCaller {
  readonly ifNotLoaded?: IfNotLoaded;
}

/** Answers `generate.more`. */
export type MoreFrames = (input: MoreFramesInput, caller?: MoreCaller) => Promise<SubmitResult>;

/** The generation turn asked for. */
const generateTurnOf = (deps: Pick<SubmitGenerationDeps, 'turns'>, id: TurnId): GenerateTurn => {
  const turn = deps.turns.findById(id);
  if (turn === undefined) {
    throw new AppError('NOT_FOUND', `No turn ${id}`, { details: { id } });
  }
  if (turn.kind !== 'generate') {
    throw conflictRefusal(
      DOOR_REFUSAL.notGenerate,
      `Turn ${turn.id} is not a generation: only a generation gets more frames`,
      { turnId: turn.id },
    );
  }
  return turn;
};

/**
 * Judges what the raise asks against the turn's jobs, before anything is stored: `count` needs a frame still to run, `seeds`
 * may not repeat one a job holds, and the frames together stay within `MAX_SEEDS_PER_REQUEST`. A cancelled or failed job holds
 * no seed: its frame is not made, so the seed may come back.
 */
const refuseUnfit = (turn: GenerateTurn, jobs: readonly Job[], input: MoreFramesInput): void => {
  const seeds = input.seeds === undefined ? undefined : new Set(input.seeds);
  if (seeds === undefined && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state))) {
    throw conflictRefusal(
      DOOR_REFUSAL.turnEnded,
      `Turn ${turn.id} has no frame left to run: make a new request for more variants`,
      { turnId: turn.id },
    );
  }
  const making = jobs.filter((job) => job.state !== 'cancelled' && job.state !== 'failed');
  const taken = [...(seeds ?? [])].filter((seed) => making.some((job) => job.seed === seed));
  if (taken.length > 0) {
    throw conflictRefusal(
      DOOR_REFUSAL.seedTaken,
      `Turn ${turn.id} already holds ${taken.join(', ')}`,
      { turnId: turn.id, seeds: taken },
    );
  }
  if (making.length + (seeds?.size ?? input.count ?? 0) > MAX_SEEDS_PER_REQUEST) {
    throw new AppError(
      'INVALID_INPUT',
      `A request holds at most ${String(MAX_SEEDS_PER_REQUEST)} frames: it has ${String(making.length)}`,
      { details: { reason: 'range', max: MAX_SEEDS_PER_REQUEST, frames: making.length } },
    );
  }
};

/** The turn's stored request with the seeds this call adds, by the turn's own author. */
const requestOf = (
  turn: GenerateTurn,
  input: MoreFramesInput,
  caller: MoreCaller | undefined,
): GenerationRequest => ({
  ...turn.request,
  author: turn.author,
  seeds: input.seeds ?? { count: input.count ?? 1 },
  ...(caller?.ifNotLoaded === undefined ? {} : { ifNotLoaded: caller.ifNotLoaded }),
});

/**
 * Builds the `generate.more` use case: more frames for a request in the queue, on the turn it already has. `count` draws new
 * random seeds (the turn must still have a frame queued, waiting or running); `seeds` takes exactly those, and a seed whose job
 * was cancelled or failed may come back. The new jobs are the turn's own (its project, thread, author, priority, card and
 * stored request with only the seeds new) and go through every check a submit makes; the stored turn keeps its request and
 * only its `jobIds` grow. Order of writes: the jobs, the turn's ids, `turn.updated`, `job.updated` each, then the queue.
 * @throws {AppError} `NOT_FOUND` (no such turn, or its project is gone), `CONFLICT` with `details.reason` `not-generate`,
 * `turn-ended` or `seed-taken` (`details.seeds`), `INVALID_INPUT` with `details.reason` `range` when the frames would pass
 * `MAX_SEEDS_PER_REQUEST`, and whatever `generate.submit` refuses.
 */
export const makeMoreFrames = (deps: SubmitGenerationDeps): MoreFrames => {
  // a raise judges the turn's jobs before its checks await and stores after them: raises of one turn take turns, so two close
  // ones never both pass the seed and range checks against the same jobs
  const raising = new Map<TurnId, Promise<unknown>>();
  return (input, caller) => {
    const before = raising.get(input.turnId) ?? Promise.resolve();
    const raised = before.then(() => raise(deps, input, caller));
    const settled = raised.catch(() => undefined);
    raising.set(input.turnId, settled);
    void settled.then(() => {
      if (raising.get(input.turnId) === settled) {
        raising.delete(input.turnId);
      }
    });
    return raised;
  };
};

/**
 * The card a raise files its new jobs into: the card the turn's jobs already hold; for a request of one seed, which has none, the
 * card its finished frame stands in, else a new one given now. The new jobs are a batch then: the request is of several seeds
 * from here on.
 */
const raisedCardOf = (deps: SubmitGenerationDeps, jobs: readonly Job[]): VersionBase => {
  const filed = jobs.find((job) => job.cardId !== undefined);
  if (filed?.cardId !== undefined) {
    return { cardId: filed.cardId, ...(filed.batch === true ? { batch: true } : {}), warnings: [] };
  }
  const made = jobs
    .flatMap((job) => (job.state === 'done' && job.frameId !== undefined ? [job.frameId] : []))
    .map((id) => deps.frames.findById(id))
    .find((frame) => frame?.status === 'active');
  const cardId = made === undefined ? deps.ids.next('card') : cardIdOf(made);
  return { cardId, batch: true, warnings: [] };
};

/**
 * Gives the jobs of the turn that wait with no card the card a raise founded, so the request's first seed fills it as well as
 * the new ones; a job that has started keeps the card of its own. Returns the jobs it changed, as stored now.
 */
const joinWaiting = (deps: SubmitGenerationDeps, jobs: readonly Job[], cardId: CardId): Job[] =>
  jobs
    .filter((job) => job.state === 'queued' && job.cardId === undefined)
    .flatMap((job) => {
      deps.jobs.joinCard(job.id, cardId);
      const joined = deps.jobs.findById(job.id);
      return joined === undefined ? [] : [joined];
    });

/** One raise, run while no other raise of its turn runs. */
const raise = (
  deps: SubmitGenerationDeps,
  input: MoreFramesInput,
  caller: MoreCaller | undefined,
): Promise<SubmitResult> =>
  Promise.try(async () => {
    const turn = generateTurnOf(deps, input.turnId);
    const jobs = deps.jobs.list({ turnId: turn.id });
    refuseUnfit(turn, jobs, input);
    const card = raisedCardOf(deps, jobs);
    const prepared = await prepareSubmission(deps, requestOf(turn, input, caller), caller, {
      versionOf: () => card,
      held: new Set(jobs.map((job) => job.seed)),
    });
    await takeCachedMains(deps, prepared.drafts, { cardId: prepared.cardId, author: turn.author });
    const joined =
      card.batch === true && card.cardId !== undefined ? joinWaiting(deps, jobs, card.cardId) : [];
    const stored = insertJobs(deps, prepared.drafts, turn, prepared.warnings);
    const ids = stored.map((job) => job.id);
    deps.turns.appendJobs(turn.id, ids);
    deps.bus.publish({ type: 'turn.updated', data: generateTurnOf(deps, turn.id) });
    announceJobs(deps, joined);
    for (const id of announceJobs(deps, stored)) {
      deps.enqueue(id);
    }
    return answerOf(turn, prepared);
  });
