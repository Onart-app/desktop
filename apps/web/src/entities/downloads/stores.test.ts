import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { useDownloadsRun } from './stores.ts';

import type { DownloadFeed } from './downloads-model.ts';

const feed = (
  state: DownloadFeed['event']['state'],
  received: number,
  catalog: 'loras' | 'llm' = 'loras',
  path = 'a.safetensors',
): DownloadFeed => {
  const event = {
    repo: 'acme/ink',
    path,
    name: path,
    state,
    received,
    total: 1000,
    percent: Math.floor(received / 10),
  };
  return catalog === 'llm' ? { catalog, event: { ...event, role: 'model' } } : { catalog, event };
};

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('the download run', () => {
  it('counts the speed over the files of every catalog, once two seconds have passed', () => {
    const run = useDownloadsRun();

    run.note(feed('queued', 0), 0);
    expect(run.rate).toBeNull();
    run.note(feed('downloading', 1000), 1000);
    run.note(feed('downloading', 4000, 'llm', 'm.gguf'), 3000);

    // 5000 bytes (1000 of the LoRA, 4000 of the GGUF) in 3 s
    expect(run.rate).toBeCloseTo(5000 / 3, 0);
  });

  it('keeps the bytes of a finished file until the queue is empty and a new file joins', () => {
    const run = useDownloadsRun();

    run.note(feed('queued', 0), 0);
    run.note(feed('downloaded', 1000), 100);
    expect(run.doneBytes).toBe(1000);
    expect(run.rate).toBeNull();

    run.note(feed('queued', 0, 'llm', 'm.gguf'), 5000);
    expect(run.doneBytes).toBe(0);
  });

  it('keeps the finished bytes of each owner apart, until the next run begins', () => {
    const run = useDownloadsRun();

    run.note(feed('queued', 0), 0);
    run.note(feed('downloaded', 1000), 100);
    run.note(feed('downloaded', 1000, 'loras', 'c.safetensors'), 150);
    run.note(feed('downloaded', 1000, 'llm', 'm.gguf'), 160);
    // two files of one repo add up under it; another catalog's repo stands apart
    expect(Object.values(run.doneByOwner).sort()).toEqual([1000, 2000]);

    run.note(feed('queued', 0, 'llm', 'm.gguf'), 5000);
    expect(run.doneByOwner).toEqual({});
  });

  it('remembers when the bytes last grew, and forgets it once the queue is empty', () => {
    const run = useDownloadsRun();

    run.note(feed('queued', 0), 100);
    run.note(feed('downloading', 300), 1000);
    run.note(feed('downloading', 300), 4000);
    expect(run.movedAt).toBe(1000);

    run.note(feed('cancelled', 300), 5000);
    expect(run.movedAt).toBeNull();
  });

  it('does not count a file that was stopped or failed as done', () => {
    const run = useDownloadsRun();

    run.note(feed('queued', 0), 0);
    run.note(feed('cancelled', 300), 100);

    expect(run.doneBytes).toBe(0);
  });
});

describe('the download run after the stream lost events', () => {
  it('forgets the files it believed running, so the overall figures do not count a dead run', () => {
    const run = useDownloadsRun();
    run.note(feed('queued', 0), 0);
    run.note(feed('downloaded', 1000), 100);
    run.note(feed('queued', 0, 'loras', 'b.safetensors'), 200);
    run.note(feed('downloading', 500, 'loras', 'b.safetensors'), 1200);

    run.reset();

    expect(run.doneBytes).toBe(0);
    expect(run.rate).toBeNull();
    expect(run.movedAt).toBeNull();
    // the next run starts from nothing: the dead file no longer keeps the queue non-empty
    run.note(feed('queued', 0, 'llm', 'm.gguf'), 5000);
    expect(run.doneBytes).toBe(0);
  });

  it('counts the files that failed per catalog', () => {
    const run = useDownloadsRun();
    run.note(feed('queued', 0), 0);
    run.note(feed('failed', 300), 100);
    run.note(feed('queued', 0, 'llm', 'm.gguf'), 200);
    run.note(feed('cancelled', 0, 'llm', 'm.gguf'), 300);
    expect(run.failures).toEqual({ models: 0, loras: 1, llm: 0, helpers: 0 });
  });
});
