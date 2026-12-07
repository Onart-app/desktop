import { QueryClient } from '@tanstack/vue-query';
import { beforeEach, describe, expect, it } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { fakeJob, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { patchJobs } from './cache-jobs.ts';

import type { Job } from '@onart/contracts';

const orpc = createStudioQueries(makeFakeGallery().studio.client);

let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient();
});

describe('patchJobs', () => {
  const active = ['queued', 'running'] as const;
  const jobsKey = orpc.jobs.list.key({ type: 'query', input: { states: [...active], limit: 200 } });

  it('patches a known job whose state did not change, and says so', () => {
    const job = fakeJob({ state: 'running' });
    queryClient.setQueryData(jobsKey, [job]);

    const ticked = { ...job, progress: { phase: 'running' as const, step: 3, steps: 9 } };
    expect(patchJobs(queryClient, orpc, ticked)).toBe(true);
    expect(queryClient.getQueryData(jobsKey)).toEqual([ticked]);
  });

  it('copies the whole progress object, the live preview revision included', () => {
    const job = fakeJob({ state: 'running', progress: { phase: 'running', step: 3, steps: 9 } });
    queryClient.setQueryData(jobsKey, [job]);

    const previewed = {
      ...job,
      progress: { phase: 'running' as const, step: 4, steps: 9, preview: 6 },
    };
    expect(patchJobs(queryClient, orpc, previewed)).toBe(true);
    expect(queryClient.getQueryData<Job[]>(jobsKey)?.[0]?.progress).toEqual({
      phase: 'running',
      step: 4,
      steps: 9,
      preview: 6,
    });
  });

  it('adds a new job last and drops one that left the states, with no call', () => {
    const first = fakeJob({ state: 'running' });
    const second = fakeJob({ state: 'queued' });
    queryClient.setQueryData(jobsKey, [first]);

    expect(patchJobs(queryClient, orpc, second)).toBe(true);
    expect(queryClient.getQueryData(jobsKey)).toEqual([first, second]);

    // a job that moves on keeps its place; one that ended leaves
    const running = { ...second, state: 'running' as const };
    expect(patchJobs(queryClient, orpc, running)).toBe(true);
    expect(queryClient.getQueryData(jobsKey)).toEqual([first, running]);
    expect(patchJobs(queryClient, orpc, { ...first, state: 'done' })).toBe(true);
    expect(queryClient.getQueryData(jobsKey)).toEqual([running]);
  });

  it('takes a burst of new jobs into the list as it comes', () => {
    queryClient.setQueryData(jobsKey, []);
    const burst = Array.from({ length: 128 }, () => fakeJob({ state: 'queued' }));
    for (const job of burst) {
      patchJobs(queryClient, orpc, job);
    }
    expect(queryClient.getQueryData<Job[]>(jobsKey)).toHaveLength(128);
  });

  it('declines when no list of active jobs is cached, so the caller invalidates', () => {
    expect(patchJobs(new QueryClient(), orpc, fakeJob({ state: 'running' }))).toBe(false);
  });
});
