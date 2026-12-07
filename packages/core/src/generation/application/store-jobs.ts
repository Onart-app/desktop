import { jobReads } from '@onart/contracts';

import { priorityFor } from '../domain/priority.ts';
import { takeCachedMain } from '../../frames/index.ts';

import type { CachedMainDeps } from '../../frames/index.ts';
import type { EventBus } from '../../events/index.ts';
import type { JobRepository } from '../../queue/index.ts';
import type { Clock } from '../../system/index.ts';
import type { JobDraft } from './prepare-jobs.ts';
import type { CardId, Job, JobId, Turn } from '@onart/contracts';

/** What storing the jobs of a request needs. */
export interface StoreJobsDeps {
  jobs: JobRepository;
  clock: Clock;
  bus: EventBus;
}

/** The job row of a draft: `cached` at once when a frame answers it, else `queued`. */
const jobOf = (deps: Pick<StoreJobsDeps, 'clock'>, draft: JobDraft, turn: Turn): Job => {
  const { job: resolved } = draft;
  const reads = jobReads(resolved);
  const now = deps.clock.now().toISOString();
  return {
    id: resolved.jobId,
    turnId: turn.id,
    projectId: turn.projectId,
    threadId: turn.threadId,
    author: turn.author,
    model: resolved.model,
    mode: resolved.mode,
    seed: resolved.seed,
    state: draft.cached === undefined ? 'queued' : 'cached',
    priority: priorityFor(turn.author),
    attempts: 0,
    ...(draft.cached === undefined ? {} : { frameId: draft.cached.id, finishedAt: now }),
    ...(resolved.cardId === undefined ? {} : { cardId: resolved.cardId }),
    ...(resolved.batch === true ? { batch: true as const } : {}),
    ...(reads.length === 0 ? {} : { reads }),
    ...(draft.estimate === undefined ? {} : { estimate: draft.estimate }),
    createdAt: now,
  };
};

/** Stores the new jobs of a turn, in the drafts' order. */
export const insertJobs = (
  deps: Pick<StoreJobsDeps, 'jobs' | 'clock'>,
  drafts: readonly JobDraft[],
  turn: Turn,
  warnings: readonly string[],
): Job[] =>
  drafts.map((draft) => {
    const job = jobOf(deps, draft, turn);
    deps.jobs.insert({ job, resolved: draft.job, key: draft.key, warnings });
    // the store derives the prompt line and the settled parameters from the resolved request: announce the job it reads back
    return deps.jobs.findById(job.id) ?? job;
  });

/** Announces stored jobs; returns the ones that go to the executor. */
export const announceJobs = (deps: Pick<StoreJobsDeps, 'bus'>, jobs: readonly Job[]): JobId[] => {
  for (const job of jobs) {
    deps.bus.publish({ type: 'job.updated', data: job });
  }
  return jobs.filter((job) => job.state === 'queued').map((job) => job.id);
};

/** A cached seed in the request's card, asked by the user, becomes the card's main (`takeCachedMain`). */
export const takeCachedMains = async (
  deps: Pick<CachedMainDeps, 'setMain'>,
  drafts: readonly JobDraft[],
  card: { cardId: CardId | undefined; author: Turn['author'] },
): Promise<void> => {
  for (const draft of drafts) {
    await takeCachedMain(deps.setMain, draft.cached, card);
  }
};
