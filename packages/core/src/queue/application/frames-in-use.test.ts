import { describe, expect, it } from 'vitest';

import { makeMemoryJobs } from '../testing/index.ts';
import { makeFramesInUse } from './frames-in-use.ts';

import type { Job, JobState, PostProcessWork, ResolvedImage, ResolvedJob } from '@onart/contracts';

const frame = (n: number) => `frm_000000000${String(n)}` as const;
const image = (ref: ResolvedImage['ref']): ResolvedImage => ({
  ref,
  sha256: 'a'.repeat(64),
  path: 'E:\\in\\a.png',
  width: 64,
  height: 64,
});

let counter = 0;

/** Stores a job in `state` that reads the given inputs. */
const add = (
  jobs: ReturnType<typeof makeMemoryJobs>,
  state: JobState,
  inputs: {
    refs?: ResolvedImage[];
    init?: ResolvedImage;
    mask?: ResolvedImage;
    images?: ResolvedJob['images'];
  },
  postprocess?: PostProcessWork,
): void => {
  counter += 1;
  const job: Job = {
    id: `job_000000000${String(counter)}`,
    turnId: 'trn_aaaaaaaaaa',
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    author: 'user',
    model: 'a',
    mode: 't2i',
    seed: counter,
    state,
    priority: 10,
    attempts: 0,
    createdAt: '2026-10-18T10:00:00.000Z',
  };
  const resolved = {
    refs: inputs.refs ?? [],
    init: inputs.init,
    mask: inputs.mask,
    images: inputs.images,
  } as ResolvedJob;
  jobs.insert({
    job,
    resolved,
    key: 'k',
    warnings: [],
    ...(postprocess === undefined ? {} : { postprocess }),
  });
};

describe('makeFramesInUse: the frames a job that has not ended reads', () => {
  it('finds a frame used as a ref, an init image, a mask or a named input by a queued, waiting, starting or running job', () => {
    const jobs = makeMemoryJobs();
    add(jobs, 'queued', { refs: [image(frame(1))] });
    add(jobs, 'waiting_gpu', { init: image(frame(2)) });
    add(jobs, 'starting', { mask: image(frame(3)) });
    add(jobs, 'running', { images: { control: [image(frame(4))] } });

    const inUse = makeFramesInUse({ jobs });
    expect(inUse([frame(1), frame(2), frame(3), frame(4), frame(5)])).toEqual([
      frame(1),
      frame(2),
      frame(3),
      frame(4),
    ]);
  });

  it('finds the source frame of a post-processing job', () => {
    const jobs = makeMemoryJobs();
    add(jobs, 'running', {}, { kind: 'upscale-2048', source: image(frame(6)), baseName: 'x_2048' });
    expect(makeFramesInUse({ jobs })([frame(6), frame(7)])).toEqual([frame(6)]);
  });

  it('ignores jobs that have ended, answers each frame once in the order asked, and nothing for no match', () => {
    const jobs = makeMemoryJobs();
    for (const state of ['done', 'failed', 'cancelled', 'cached'] as const) {
      add(jobs, state, { refs: [image(frame(1))] });
    }
    add(jobs, 'queued', { refs: [image(frame(8)), image(frame(9))] });
    add(jobs, 'running', { refs: [image(frame(8))] });

    const inUse = makeFramesInUse({ jobs });
    expect(inUse([frame(1)])).toEqual([]);
    expect(inUse([frame(9), frame(8), frame(9)])).toEqual([frame(9), frame(8)]);
    expect(inUse([])).toEqual([]);
  });
});
