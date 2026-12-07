import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeManualTimers,
  makeMemoryEventBus,
  makeMemoryJobs,
} from '../../testing/index.ts';
import { makeStopProjectJobs } from './stop-project-jobs.ts';

import type { Job, JobId, LlmTask, QueueStatus, ResolvedJob } from '@onart/contracts';

const WAIT_MS = 1_000;

const job = (n: number, state: Job['state'], projectId = 'prj_aaaaaaaaaa'): Job => ({
  id: `job_000000000${String(n)}`,
  turnId: 'trn_aaaaaaaaaa',
  projectId: projectId as Job['projectId'],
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

/** A queue whose scheduler removes a queued job at once and leaves a running one running until the test ends it. */
const setup = (...initial: Job[]) => {
  const jobs = makeMemoryJobs();
  for (const one of initial) {
    jobs.insert({ job: one, resolved: {} as ResolvedJob, key: 'k', warnings: [] });
  }
  const bus = makeMemoryEventBus(makeFixedClock('2026-10-16T12:00:00.000Z'));
  const timers = makeManualTimers();
  const asked: JobId[] = [];
  const finish = (id: JobId): void => {
    const found = jobs.findById(id);
    if (found !== undefined) {
      const next: Job = { ...found, state: 'cancelled' };
      jobs.update(next);
      bus.publish({ type: 'job.updated', data: next });
    }
  };
  const calls: LlmTask[] = [];
  const stop = makeStopProjectJobs({
    jobs,
    bus,
    timers,
    waitMs: () => WAIT_MS,
    scheduler: {
      status: () => ({ llm: [...calls] }) as unknown as QueueStatus,
      cancelLease: (id) => {
        const at = calls.findIndex((task) => task.id === id);
        calls.splice(at, 1);
        bus.publish({ type: 'queue.status', data: { llm: [...calls] } as unknown as QueueStatus });
        return true;
      },
      cancel: (id) => {
        asked.push(id);
        if (jobs.findById(id)?.state === 'queued') {
          finish(id);
        }
        return true;
      },
    },
  });
  return { stop, finish, timers, asked, calls };
};

describe('makeStopProjectJobs', () => {
  it('cancels the live jobs of the project only and resolves once a running one has ended', async () => {
    const { stop, finish, timers, asked } = setup(
      job(1, 'done'),
      job(2, 'running'),
      job(3, 'queued'),
      job(4, 'queued', 'prj_bbbbbbbbbb'),
    );
    let ended = false;

    const stopping = stop('prj_aaaaaaaaaa').then(() => {
      ended = true;
    });
    await Promise.resolve();
    expect(ended).toBe(false);
    finish('job_0000000002');
    await stopping;

    expect(asked.sort()).toEqual(['job_0000000002', 'job_0000000003']);
    expect(timers.pending()).toBe(0);
  });

  it('answers CONFLICT busy when a job is still live after the wait', async () => {
    const { stop, timers } = setup(job(1, 'running'));

    const stopping = stop('prj_aaaaaaaaaa');
    timers.advance(WAIT_MS);

    await expect(stopping).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
  });

  it('cancels the project’s helper calls too, and keeps another project’s', async () => {
    const { stop, calls } = setup();
    const call = (id: string, projectId: string) =>
      ({ id, kind: 'prompt', state: 'waiting', label: 'x', author: 'user', projectId }) as LlmTask;
    calls.push(call('llm_aaaaaaaaaa', 'prj_aaaaaaaaaa'), call('llm_bbbbbbbbbb', 'prj_bbbbbbbbbb'));

    await stop('prj_aaaaaaaaaa');

    expect(calls.map((task) => task.id)).toEqual(['llm_bbbbbbbbbb']);
  });
});
