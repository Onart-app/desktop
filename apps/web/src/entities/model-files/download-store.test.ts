import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { useModelDownloadsStore } from './download-store.ts';

import type { ModelDownloadEvent } from '@onart/contracts';

const TOTAL = 1000;
const event = (
  role: string,
  state: ModelDownloadEvent['state'],
  received = 0,
  error?: ModelDownloadEvent['error'],
): ModelDownloadEvent => ({
  target: 't',
  role,
  name: `${role}.bin`,
  state,
  received,
  total: TOTAL,
  percent: Math.floor((received / TOTAL) * 100),
  run: { received, total: TOTAL, percent: Math.floor((received / TOTAL) * 100) },
  ...(error === undefined ? {} : { error }),
});

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('the model downloads store', () => {
  it('keeps the last failure of a file and clears it when the file is queued again', () => {
    const store = useModelDownloadsStore();
    store.note(event('a', 'queued'));
    store.note(event('a', 'failed', 0, { reason: 'http', message: 'HTTP 503' }));
    expect(store.failures['t/a']).toEqual({ reason: 'http', message: 'HTTP 503' });
    store.note(event('a', 'queued'));
    expect(store.failures['t/a']).toBeUndefined();
  });

  it('keeps the variants of one role apart', () => {
    const store = useModelDownloadsStore();
    const quant = (variant: string, state: ModelDownloadEvent['state']): ModelDownloadEvent => ({
      ...event('a', state),
      variant,
    });
    store.note(quant('int4', 'queued'));
    store.note(quant('int4', 'failed'));
    store.note(quant('int8', 'queued'));
    expect(Object.keys(store.failures)).toEqual(['t/a/int4']);
    expect(Object.keys(store.run)).toEqual(['t/a/int8']);
  });

  it('keeps a failed file without an error as «other»', () => {
    const store = useModelDownloadsStore();
    store.note(event('a', 'failed'));
    expect(store.failures['t/a']).toEqual({ reason: 'other', message: '' });
  });

  it('keeps the files of a run, finished ones included, and starts a new run from an idle queue', () => {
    const store = useModelDownloadsStore();
    store.note(event('a', 'queued'));
    store.note(event('b', 'queued'));
    store.note(event('a', 'downloading', 400));
    store.note(event('a', 'downloaded', TOTAL));
    expect(store.run).toEqual({ 't/a': TOTAL, 't/b': 0 });
    store.note(event('b', 'downloaded', TOTAL));
    store.note(event('c', 'queued'));
    expect(store.run).toEqual({ 't/c': 0 });
  });

  it('signals a run that ended with every file downloaded', () => {
    const store = useModelDownloadsStore();
    store.note(event('a', 'queued'));
    store.note(event('b', 'queued'));
    store.note(event('a', 'downloaded', TOTAL));
    expect(store.drained.seq).toBe(0);
    store.note(event('b', 'downloaded', TOTAL));
    expect(store.drained.seq).toBe(1);
  });

  it('signals nothing for a run that failed or was stopped', () => {
    const store = useModelDownloadsStore();
    store.note(event('a', 'queued'));
    store.note(event('b', 'queued'));
    store.note(event('a', 'failed', 0, { reason: 'network', message: 'reset' }));
    store.note(event('b', 'downloaded', TOTAL));
    expect(store.drained.seq).toBe(0);
    store.note(event('a', 'queued'));
    store.note(event('a', 'cancelled'));
    expect(store.drained.seq).toBe(0);
    store.note(event('a', 'queued'));
    store.note(event('a', 'downloaded', TOTAL));
    expect(store.drained.seq).toBe(1);
  });
});

describe('the model downloads store after the stream lost events', () => {
  it('forgets the files believed running, so the next run can end clean', () => {
    const store = useModelDownloadsStore();
    store.note(event('a', 'queued'));
    store.note(event('b', 'queued'));
    store.note(event('b', 'downloaded', TOTAL));
    // the end of `a` was among the lost events: the run never ends clean
    expect(store.drained.seq).toBe(0);

    store.reset();
    expect(store.run).toEqual({});

    store.note(event('c', 'queued'));
    store.note(event('c', 'downloaded', TOTAL));
    expect(store.drained.seq).toBe(1);
  });
});
