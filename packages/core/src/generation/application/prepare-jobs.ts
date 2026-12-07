import { AppError, planSeeds } from '@onart/contracts';

import { frameKey } from '../../frames/index.ts';

import type { FrameRepository } from '../../frames/index.ts';
import type { IdGen } from '../../system/index.ts';
import type { RequestResolution } from '../domain/resolve-request.ts';
import type { SeedSource } from './ports.ts';
import type { CardId, Frame, GenerationRequest, ResolvedJob } from '@onart/contracts';

/** One seed of a request, ready to be stored: its job, its key and the frame that answers it. */
export interface JobDraft {
  readonly job: ResolvedJob;
  readonly key: string;
  /** The active frame with this key (unless `force`): the job is `cached`, nothing runs. */
  readonly cached: Frame | undefined;
  /** What the frame is estimated to cost on a remote model whose price is known (`withEstimates`); the job holds it from its submit. */
  readonly estimate?: number | undefined;
}

/** What `prepareJobs` needs. */
export interface PrepareDeps {
  frames: Pick<FrameRepository, 'findActiveByKey'>;
  seeds: SeedSource;
  ids: IdGen;
}

/** What the drafts are made in: the card they make versions of, and the seeds a request that grows already holds. */
export interface DraftingContext {
  readonly cardId?: CardId | undefined;
  /** Set when `cardId` is the card the request itself founded: each job it makes carries `batch`, a cached seed none. */
  readonly batch?: true | undefined;
  readonly held?: ReadonlySet<number> | undefined;
}

/** How many random seeds are tried per seed asked for before giving up. */
const DRAWS_PER_SEED = 20;

/**
 * One draft per seed of the request: the given seeds as they are — an
 * existing active frame with the same key makes that job `cached` — and for random seeds
 * (a count, or none given) draws that no active frame of the same parameters already has,
 * so "more variants" are always new. `force` skips the cache. With `cardId` every job makes a new version of that card (plan
 * 3.110, `asVersion`): the id rides the job, never the key (where a picture is filed is not what it shows). With `held`, the
 * seeds a request that grows already has (`generate.more`), a random draw never repeats one.
 * @throws {AppError} `INTERNAL` when fresh random seeds cannot be found (a broken source).
 */
export const prepareJobs = (
  deps: PrepareDeps,
  request: GenerationRequest,
  resolution: RequestResolution,
  { cardId, batch, held = new Set<number>() }: DraftingContext = {},
): JobDraft[] => {
  const draft = (seed: number): JobDraft => {
    const drawn = resolution.job(seed, deps.ids.next('job'));
    const key = frameKey(drawn);
    const found =
      request.force === true ? undefined : deps.frames.findActiveByKey(request.projectId, key);
    // a frame finished from some of its steps is not the picture its key asks for
    const cached =
      found?.origin === 'generated' && found.stepsDone !== undefined ? undefined : found;
    // a cached seed of a batch stays in the card its frame already stands in
    const filed =
      cardId === undefined || (batch === true && cached !== undefined)
        ? drawn
        : { ...drawn, cardId, ...(batch === true ? { batch } : {}) };
    return { job: filed, key, cached };
  };
  const plan = planSeeds(request.seeds);
  if (plan.kind === 'given') {
    return plan.seeds.map(draft);
  }
  const drafts: JobDraft[] = [];
  const used = new Set<number>(held);
  for (let tries = 0; drafts.length < plan.count; tries += 1) {
    if (tries >= plan.count * DRAWS_PER_SEED) {
      throw new AppError('INTERNAL', 'Could not draw random seeds that are new');
    }
    const seed = deps.seeds.next();
    if (used.has(seed)) {
      continue;
    }
    used.add(seed);
    const candidate = draft(seed);
    if (candidate.cached === undefined) {
      drafts.push(candidate);
    }
  }
  return drafts;
};
