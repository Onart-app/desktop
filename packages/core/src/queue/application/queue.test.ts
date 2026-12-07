import { describe, expect, it } from 'vitest';

import { makeFixedClock, makeMemoryEventBus, makeMemoryJobs } from '../../testing/index.ts';
import { makeCancelInterruptedJobs, makeGetJob, makeListJobs } from './job-queries.ts';
import { makeJobTracker } from './job-tracker.ts';

import type { Job, ResolvedJob } from '@onart/contracts';

const job = (n: number, state: Job['state'] = 'queued', over: Partial<Job> = {}): Job => ({
  id: `job_000000000${String(n)}`,
  turnId: 'trn_aaaaaaaaaa',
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
  ...over,
});

const setup = (...initial: Job[]) => {
  const clock = makeFixedClock('2026-10-16T12:00:00.000Z');
  const jobs = makeMemoryJobs();
  for (const one of initial) {
    jobs.insert({ job: one, resolved: {} as ResolvedJob, key: 'k', warnings: [] });
  }
  const bus = makeMemoryEventBus(clock);
  return { clock, jobs, bus, tracker: makeJobTracker({ jobs, bus, clock }) };
};

describe('makeJobTracker', () => {
  it('stamps times, counts the attempt, publishes every change and drops stale progress', () => {
    const { tracker, jobs, bus, clock } = setup(job(1));

    tracker.move('job_0000000001', 'starting');
    clock.set('2026-10-16T12:00:05.000Z');
    tracker.move('job_0000000001', 'running');
    tracker.report('job_0000000001', { phase: 'running', step: 3, steps: 10 });
    clock.set('2026-10-16T12:00:09.000Z');
    tracker.move('job_0000000001', 'done', { frameId: 'frm_0000000001' });

    expect(jobs.findById('job_0000000001')).toEqual({
      ...job(1),
      state: 'done',
      attempts: 1,
      startedAt: '2026-10-16T12:00:00.000Z',
      finishedAt: '2026-10-16T12:00:09.000Z',
      frameId: 'frm_0000000001',
    });
    expect(bus.events.map((event) => event.type)).toEqual(Array(4).fill('job.updated'));
  });

  it('moves a job to waiting_gpu and back to queued for a retry without stamping an end', () => {
    const { tracker, jobs } = setup(job(1));
    tracker.move('job_0000000001', 'waiting_gpu');
    tracker.move('job_0000000001', 'starting');
    tracker.move('job_0000000001', 'running');
    tracker.move('job_0000000001', 'queued');
    tracker.move('job_0000000001', 'starting');

    expect(jobs.findById('job_0000000001')).toMatchObject({ state: 'starting', attempts: 2 });
    expect(jobs.findById('job_0000000001')?.finishedAt).toBeUndefined();
  });

  it('refuses a move the state machine forbids and an unknown job', () => {
    const { tracker } = setup(job(1, 'done'));

    expect(() => tracker.move('job_0000000001', 'running')).toThrow(
      expect.objectContaining({ code: 'CONFLICT' }) as Error,
    );
    expect(() => tracker.move('job_0000000002', 'starting')).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND' }) as Error,
    );
  });
});

describe('job queries and the restart sweep', () => {
  it('gets and lists jobs, newest first', async () => {
    const { jobs } = setup(job(1, 'done'), job(2), job(3, 'failed'));

    expect((await makeGetJob({ jobs })({ id: 'job_0000000002' })).seed).toBe(2);
    await expect(makeGetJob({ jobs })({ id: 'job_0000000009' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const list = makeListJobs({ jobs });
    expect((await list({})).map((one) => one.seed)).toEqual([3, 2, 1]);
    expect((await list({ states: ['failed', 'done'], limit: 1 })).map((one) => one.seed)).toEqual([
      3,
    ]);
  });

  it('cancels what a previous run left unfinished and leaves finished jobs alone', () => {
    const { jobs, tracker, bus } = setup(
      job(1, 'done'),
      job(2),
      job(3, 'running'),
      job(4, 'cached'),
    );

    const swept = makeCancelInterruptedJobs({ jobs, tracker })();

    expect(swept).toBe(2);
    expect(jobs.records.map((record) => record.job.state)).toEqual([
      'done',
      'cancelled',
      'cancelled',
      'cached',
    ]);
    expect(bus.events).toHaveLength(2);
  });

  it('fails a remote job a restart interrupted after it began, keeping its request id, and cancels one never sent', () => {
    const { jobs, tracker } = setup(
      job(1, 'running', { model: 'remote', progress: { phase: 'running', requestId: 'req-9' } }),
      job(2, 'queued', { model: 'remote' }),
      job(3, 'running', { model: 'local' }),
    );

    makeCancelInterruptedJobs({
      jobs,
      tracker,
      providerOf: (model) => (model === 'remote' ? 'fal' : undefined),
    })();

    const [sent, never, local] = jobs.records.map((record) => record.job);
    expect(sent).toMatchObject({
      state: 'failed',
      error: {
        code: 'PROVIDER_FAILED',
        details: { provider: 'fal', reason: 'interrupted', requestId: 'req-9' },
      },
    });
    expect([never?.state, local?.state]).toEqual(['cancelled', 'cancelled']);
  });
});
