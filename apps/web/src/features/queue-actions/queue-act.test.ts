import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordAct, useActStore } from '../../shared/lib/index.ts';
import { restoreFlips } from './queue-act.ts';

import type { Restore } from '../../entities/frame/index.ts';
import type { StudioClient } from '../../shared/api/index.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('the queue acts enter the history', () => {
  it('undo puts the seeds back into their request and redo cancels only the restored jobs', async () => {
    let jobs = 0;
    const more = vi.fn(() => {
      jobs += 1;
      return Promise.resolve({ turnId: 'trn_1', jobIds: [`job_${String(jobs)}`] });
    });
    const run = vi.fn(() => {
      jobs += 1;
      return Promise.resolve({ turnId: 'trn_9', jobIds: [`job_${String(jobs)}`] });
    });
    const cancel = vi.fn(() => Promise.resolve({ cancelled: [] }));
    const clear = vi.fn();
    const client = {
      generate: { more },
      postprocess: { run },
      jobs: { cancel },
      queue: { clear },
    } as unknown as StudioClient;
    const refresh = vi.fn();
    const work = [
      { kind: 'more', turnId: 'trn_1', seeds: [1, 2] },
      { kind: 'postprocess', request: { kind: 'upscale-2048' } },
    ] as unknown as Restore[];
    recordAct({
      mark: 'setting',
      label: 'Чергу очищено',
      ...restoreFlips(client, () => Promise.resolve(work), refresh),
    });
    const act = useActStore();

    expect((await act.flipLatest('undo')).kind).toBe('done');
    expect(more).toHaveBeenCalledWith({ turnId: 'trn_1', seeds: [1, 2] });
    expect(run).toHaveBeenCalledTimes(1);

    expect((await act.flipLatest('redo')).kind).toBe('done');
    expect(cancel.mock.calls).toEqual([[{ id: 'job_1' }], [{ id: 'job_2' }]]);
    expect(clear).not.toHaveBeenCalled();

    // the next undo puts the work back once more, and the next redo cancels only that
    await act.flipLatest('undo');
    await act.flipLatest('redo');
    expect(cancel.mock.calls.slice(2)).toEqual([[{ id: 'job_3' }], [{ id: 'job_4' }]]);
    expect(refresh).toHaveBeenCalledTimes(4);
  });

  it('a retry after a failure midway puts back and cancels only what is left', async () => {
    let calls = 0;
    const more = vi.fn(() => {
      calls += 1;
      return calls === 2
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ turnId: 'trn_1', jobIds: [`job_${String(calls)}`] });
    });
    const cancel = vi
      .fn<() => Promise<{ cancelled: never[] }>>()
      .mockResolvedValueOnce({ cancelled: [] })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ cancelled: [] });
    const client = {
      generate: { more },
      postprocess: { run: vi.fn() },
      jobs: { cancel },
    } as unknown as StudioClient;
    const work = [
      { kind: 'more', turnId: 'trn_1', seeds: [1] },
      { kind: 'more', turnId: 'trn_1', seeds: [2] },
    ] as unknown as Restore[];
    recordAct({
      mark: 'setting',
      label: 'Чергу очищено',
      ...restoreFlips(client, () => Promise.resolve(work), vi.fn()),
    });
    const act = useActStore();

    expect((await act.flipLatest('undo')).kind).toBe('failed');
    expect((await act.flipLatest('undo')).kind).toBe('done');
    expect(more).toHaveBeenCalledTimes(3);

    expect((await act.flipLatest('redo')).kind).toBe('failed');
    expect((await act.flipLatest('redo')).kind).toBe('done');
    expect(cancel.mock.calls).toEqual([[{ id: 'job_1' }], [{ id: 'job_3' }], [{ id: 'job_3' }]]);
  });
});
