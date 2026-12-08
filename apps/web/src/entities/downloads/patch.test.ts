import { QueryClient } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { fakeLorasStudio } from '../../testing/loras-studio.ts';
import { helperFile, modelFile } from '../../testing/downloads-studio.ts';
import { patchDownloads } from './patch.ts';

import type { DownloadFeed } from './downloads-model.ts';
import type { ActiveDownloads } from '@onart/contracts';

describe('patchDownloads', () => {
  it('keeps the model name the studio gave a row when an event moves its progress', () => {
    const orpc = createStudioQueries(fakeLorasStudio([]).gallery.studio.client);
    const queryClient = new QueryClient();
    const key = orpc.models.downloads.key({ type: 'query' });
    const row = modelFile({ modelName: 'Qwen-Image 2.1', state: 'queued' });
    queryClient.setQueryData<ActiveDownloads>(key, { downloads: [row] });

    patchDownloads(queryClient, orpc, {
      catalog: 'models',
      event: {
        target: row.target,
        role: row.role,
        name: row.name,
        state: 'downloading',
        received: 500,
        total: 1000,
        percent: 50,
        run: { received: 500, total: 1000, percent: 50 },
      },
    });

    expect(queryClient.getQueryData<ActiveDownloads>(key)?.downloads).toEqual([
      {
        ...row,
        state: 'downloading',
        received: 500,
        percent: 50,
        run: { received: 500, total: 1000, percent: 50 },
      },
    ]);
  });
});

describe('patchDownloads naming a helper file', () => {
  it('keeps the title the studio gave a row when an event moves its progress', () => {
    const orpc = createStudioQueries(fakeLorasStudio([]).gallery.studio.client);
    const queryClient = new QueryClient();
    const key = orpc.models.downloads.key({ type: 'query' });
    const row = { ...helperFile({ state: 'queued' }), title: 'InSPyReNet base' };
    queryClient.setQueryData<ActiveDownloads>(key, { downloads: [row] });

    patchDownloads(queryClient, orpc, {
      catalog: 'helpers',
      event: {
        id: row.id,
        name: row.name,
        state: 'downloading',
        received: 500,
        total: 1000,
        percent: 50,
        run: { received: 500, total: 1000, percent: 50 },
      },
    });

    expect(queryClient.getQueryData<ActiveDownloads>(key)?.downloads).toEqual([
      {
        ...row,
        state: 'downloading',
        received: 500,
        percent: 50,
        run: { received: 500, total: 1000, percent: 50 },
      },
    ]);
  });
});

describe('patchDownloads reading what ended', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads what ended once for a burst of events that change it', () => {
    vi.useFakeTimers();
    const orpc = createStudioQueries(fakeLorasStudio([]).gallery.studio.client);
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const row = modelFile({ state: 'queued' });
    const event = (state: 'queued' | 'failed' | 'cancelled'): DownloadFeed => ({
      catalog: 'models',
      event: {
        target: row.target,
        role: row.role,
        name: row.name,
        state,
        received: 0,
        total: 1000,
        percent: 0,
        run: { received: 0, total: 1000, percent: 0 },
      },
    });

    for (const state of ['queued', 'failed', 'cancelled', 'failed', 'queued'] as const) {
      patchDownloads(queryClient, orpc, event(state));
    }
    const endedReads = (): number =>
      invalidate.mock.calls.filter(
        ([filter]) =>
          typeof filter === 'object' &&
          JSON.stringify(filter.queryKey) === JSON.stringify(orpc.models.endedDownloads.key()),
      ).length;
    expect(endedReads()).toBe(0);

    vi.runAllTimers();
    expect(endedReads()).toBe(1);

    patchDownloads(queryClient, orpc, event('failed'));
    vi.runAllTimers();
    expect(endedReads()).toBe(2);
  });

  it('reads the list again once when a model file joins it without its name', () => {
    vi.useFakeTimers();
    const orpc = createStudioQueries(fakeLorasStudio([]).gallery.studio.client);
    const queryClient = new QueryClient();
    queryClient.setQueryData<ActiveDownloads>(orpc.models.downloads.key({ type: 'query' }), {
      downloads: [],
    });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const row = modelFile({ state: 'queued' });
    const joined = (role: string): DownloadFeed => ({
      catalog: 'models',
      event: {
        target: row.target,
        role,
        name: row.name,
        state: 'queued',
        received: 0,
        total: 1000,
        percent: 0,
        run: { received: 0, total: 1000, percent: 0 },
      },
    });

    patchDownloads(queryClient, orpc, joined('diffusion'));
    patchDownloads(queryClient, orpc, joined('vae'));
    vi.runAllTimers();

    const reads = invalidate.mock.calls.filter(
      ([filter]) =>
        typeof filter === 'object' &&
        JSON.stringify(filter.queryKey) === JSON.stringify(orpc.models.downloads.key()),
    );
    expect(reads).toHaveLength(1);
  });

  it('reads the list of files once for a burst of files that ended', () => {
    vi.useFakeTimers();
    const orpc = createStudioQueries(fakeLorasStudio([]).gallery.studio.client);
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const row = modelFile({ state: 'queued' });
    const done: DownloadFeed = {
      catalog: 'models',
      event: {
        target: row.target,
        role: row.role,
        name: row.name,
        state: 'downloaded',
        received: 1000,
        total: 1000,
        percent: 100,
        run: { received: 1000, total: 1000, percent: 100 },
      },
    };

    for (let i = 0; i < 4; i += 1) {
      patchDownloads(queryClient, orpc, done);
    }
    vi.runAllTimers();

    const listReads = invalidate.mock.calls.filter(
      ([filter]) =>
        typeof filter === 'object' &&
        JSON.stringify(filter.queryKey) === JSON.stringify(orpc.models.downloads.key()),
    );
    expect(listReads).toHaveLength(1);
  });
});

describe('patchDownloads over a helper model', () => {
  it('lists a helper file that waits or runs by its id, moves its progress in place and drops it when it ends', () => {
    vi.useFakeTimers();
    const orpc = createStudioQueries(fakeLorasStudio([]).gallery.studio.client);
    const queryClient = new QueryClient();
    const key = orpc.models.downloads.key({ type: 'query' });
    queryClient.setQueryData<ActiveDownloads>(key, { downloads: [] });
    const row = helperFile();
    const feed = (
      state: 'queued' | 'downloading' | 'downloaded',
      received: number,
    ): DownloadFeed => ({
      catalog: 'helpers',
      event: {
        id: row.id,
        name: row.name,
        state,
        received,
        total: 1000,
        percent: received / 10,
        run: { received, total: 1000, percent: received / 10 },
      },
    });

    patchDownloads(queryClient, orpc, feed('queued', 0));
    patchDownloads(queryClient, orpc, feed('downloading', 500));
    expect(queryClient.getQueryData<ActiveDownloads>(key)?.downloads).toEqual([
      {
        ...row,
        state: 'downloading',
        received: 500,
        percent: 50,
        run: { received: 500, total: 1000, percent: 50 },
      },
    ]);

    patchDownloads(queryClient, orpc, feed('downloaded', 1000));
    expect(queryClient.getQueryData<ActiveDownloads>(key)?.downloads).toEqual([]);
  });
});
