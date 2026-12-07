import { fakeJob } from './fake-gallery.ts';

import type { FakeGallery } from './fake-gallery.ts';
import type { SubmitResult } from '@onart/contracts';

/** What `generate.more` received: a turn and a count of new frames or the seeds to put back. */
export interface FakeMoreInput {
  turnId: string;
  count?: number;
  seeds?: number[];
}

let moreSerial = 900;

/**
 * The studio's `generate.more` over a fake gallery: one new queued job on the turn for each seed asked (`count` makes seeds of its
 * own), announced as `job.updated`, answered with the turn's id and only the new job ids. `received` records the input.
 */
export function fakeMore(
  gallery: Pick<FakeGallery, 'jobs' | 'updateJob'>,
  received: FakeMoreInput[],
  input: FakeMoreInput,
): Promise<SubmitResult> {
  received.push(input);
  const held = gallery.jobs.find((job) => job.turnId === input.turnId);
  if (held === undefined) {
    return Promise.reject(new Error(`the fake queue has no turn ${input.turnId}`));
  }
  moreSerial += 1;
  const seeds =
    input.seeds ?? Array.from({ length: input.count ?? 1 }, (_, index) => moreSerial * 10 + index);
  const { turnId, projectId, threadId, author, model, mode, priority, createdAt } = held;
  const added = seeds.map((seed) =>
    fakeJob({ turnId, projectId, threadId, author, model, mode, priority, createdAt, seed }),
  );
  gallery.jobs.push(...added);
  for (const job of added) {
    gallery.updateJob(job);
  }
  return Promise.resolve({
    turnId: held.turnId,
    jobIds: added.map((job) => job.id),
    cached: [],
    warnings: [],
  });
}
