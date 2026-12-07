import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { fakeJob } from '../../testing/fake-gallery.ts';
import { FINISHED_DEPTH, useFinishedStore } from './finished-store.ts';
import { showSide } from './side.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  showSide('normal');
});

const ended = (state: string, id?: string) =>
  fakeJob({ state, ...(id === undefined ? {} : { id }) });

describe('the finished jobs store', () => {
  it('lists a job that made a frame, came from the cache, or failed; a cancelled or a live one is no record', () => {
    const store = useFinishedStore();
    store.note(ended('done'), 'normal');
    store.note(ended('cached'), 'normal');
    store.note(ended('failed'), 'normal');
    store.note(ended('cancelled'), 'normal');
    store.note(ended('running'), 'normal');
    expect(store.rows.map((row) => row.job.state)).toEqual(['done', 'cached', 'failed']);
  });

  it('keeps one record per job, however often it is reported', () => {
    const store = useFinishedStore();
    const job = ended('done');
    store.note(job, 'normal', 1000);
    store.note({ ...job }, 'normal', 2000);
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]?.at).toBe(1000);
  });

  it('removes one record and nothing else', () => {
    const store = useFinishedStore();
    const first = ended('done');
    store.note(first, 'normal');
    store.note(ended('done'), 'normal');
    store.remove(first.id);
    expect(store.rows.map((row) => row.job.id)).not.toContain(first.id);
    expect(store.rows).toHaveLength(1);
  });

  it('clears every record at once, which leaves the queue’s dot nothing to read', () => {
    const store = useFinishedStore();
    store.note(ended('done'), 'normal');
    store.note(ended('failed'), 'normal');
    store.clear();
    expect(store.rows).toEqual([]);
  });

  it('drops the oldest past its bound', () => {
    const store = useFinishedStore();
    const first = ended('done');
    store.note(first, 'normal');
    for (let i = 0; i < FINISHED_DEPTH; i += 1) {
      store.note(ended('done'), 'normal');
    }
    expect(store.rows).toHaveLength(FINISHED_DEPTH);
    expect(store.rows.some((row) => row.job.id === first.id)).toBe(false);
  });

  it('keeps each side’s records apart: a job is listed on its own side, whichever side is shown', () => {
    const store = useFinishedStore();
    const mine = ended('done');
    const theirs = ended('done');
    store.note(mine, 'normal');
    store.note(theirs, 'session');
    expect(store.rows.map((row) => row.job.id)).toEqual([mine.id]);
    showSide('session');
    expect(store.rows.map((row) => row.job.id)).toEqual([theirs.id]);
    store.clear();
    expect(store.rows).toEqual([]);
    showSide('normal');
    expect(store.rows.map((row) => row.job.id)).toEqual([mine.id]);
  });

  it('drops the anonymous session’s records when it ends, and only those', () => {
    const store = useFinishedStore();
    store.note(ended('done'), 'normal');
    store.note(ended('done'), 'session');
    store.note(ended('failed'), 'session');
    store.dropSession();
    expect(store.rows).toHaveLength(1);
    showSide('session');
    expect(store.rows).toEqual([]);
  });
});
