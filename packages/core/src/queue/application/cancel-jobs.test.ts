import { describe, expect, it } from 'vitest';

import { makeMemoryJobs } from '../../testing/index.ts';
import { makeCancelJobs } from './cancel-jobs.ts';

import type { Job, JobId, ResolvedJob } from '@onart/contracts';

const job = (n: number, state: Job['state'], turnId = 'trn_aaaaaaaaaa'): Job => ({
  id: `job_000000000${String(n)}`,
  turnId: turnId as Job['turnId'],
  projectId: 'prj_aaaaaaaaaa',
  threadId: 'thr_aaaaaaaaaa',
  author: 'user',
  model: 'm',
  mode: 't2i',
  seed: n,
  state,
  priority: 10,
  attempts: 0,
  createdAt: '2026-10-16T12:00:00.000Z',
});

const setup = (...initial: Job[]) => {
  const jobs = makeMemoryJobs();
  for (const one of initial) {
    jobs.insert({ job: one, resolved: {} as ResolvedJob, key: 'k', warnings: [] });
  }
  const asked: JobId[] = [];
  const cancel = makeCancelJobs({
    jobs,
    scheduler: {
      cancel: (id) => {
        asked.push(id);
        return id !== 'job_0000000003';
      },
    },
  });
  return { cancel, asked };
};

describe('makeCancelJobs', () => {
  it('cancels one job by id and names it', async () => {
    const { cancel } = setup(job(1, 'queued'));

    expect(await cancel({ id: 'job_0000000001' })).toEqual({ cancelled: ['job_0000000001'] });
  });

  it('cancels every live job of a turn and leaves finished ones alone', async () => {
    const { cancel, asked } = setup(
      job(1, 'done'),
      job(2, 'running'),
      job(3, 'queued'),
      job(4, 'queued'),
      job(5, 'queued', 'trn_bbbbbbbbbb'),
    );

    const result = await cancel({ turnId: 'trn_aaaaaaaaaa' });

    expect(asked).toEqual(expect.arrayContaining(['job_0000000002', 'job_0000000003']));
    expect(asked).not.toContain('job_0000000001');
    expect(asked).not.toContain('job_0000000005');
    expect(result.cancelled.sort()).toEqual(['job_0000000002', 'job_0000000004']);
  });

  it('answers an empty list for a finished job and NOT_FOUND for an unknown one', async () => {
    const { cancel } = setup(job(1, 'done'));

    expect(await cancel({ id: 'job_0000000001' })).toEqual({ cancelled: [] });
    await expect(cancel({ id: 'job_0000000009' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
