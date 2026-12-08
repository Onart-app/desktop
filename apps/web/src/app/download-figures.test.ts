import { QueryClient } from '@tanstack/vue-query';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ownerFigure, runningPercent, useDownloadsRun } from '../entities/downloads/index.ts';
import { loraCard } from '../entities/lora/index.ts';
import { createStudioQueries } from '../shared/api/index.ts';
import { formatPercent, hubFileSlot, hubFileStateOf } from '../shared/lib/index.ts';
import { fakeLorasStudio, hubRepo } from '../testing/loras-studio.ts';
import { applyEvent } from './event-cache.ts';

import type {
  ActiveDownload,
  ActiveDownloads,
  HelperDownloadEvent,
  HubList,
  LoraDownloadEvent,
  StudioEvent,
} from '@onart/contracts';
import type { InfiniteData } from '@tanstack/vue-query';

const AT = '2026-10-18T11:30:00.000Z';
const REPO = 'acme/two-files';

const file = (path: string) => ({
  path,
  bytes: 100,
  sha256: 'b'.repeat(64),
  compatibility: 'compatible' as const,
  state: { state: 'missing' as const },
});

/** A query client holding a LoRA list with one repo of two files and an empty `models.downloads`, as the studio's first answers leave it. */
function setup() {
  const studio = fakeLorasStudio([hubRepo(REPO, { files: [file('a'), file('b')], fileCount: 2 })]);
  const orpc = createStudioQueries(studio.gallery.studio.client);
  const queryClient = new QueryClient();
  const listKey = orpc.loras.hubList.key({
    input: { model: 'qwen-image-2.1', sort: 'popular' },
    type: 'infinite',
  });
  queryClient.setQueryData<InfiniteData<HubList, number | undefined>>(listKey, {
    pages: [
      structuredClone({
        fetch: studio.hub.fetch,
        items: studio.hub.items,
        total: 1,
        next: null,
        hidden: 0,
      }),
    ],
    pageParams: [undefined],
  });
  const downloadsKey = orpc.models.downloads.key({ type: 'query' });
  queryClient.setQueryData<ActiveDownloads>(downloadsKey, { downloads: [] });
  return { orpc, queryClient, listKey, downloadsKey };
}

/** The figures one owner reads on its three surfaces: its hub row, its row in the downloads list, the top bar. */
function figuresOf(
  queryClient: QueryClient,
  listKey: readonly unknown[],
  downloadsKey: readonly unknown[],
) {
  const repo = queryClient.getQueryData<InfiniteData<HubList>>(listKey)?.pages[0]?.items[0];
  const files = queryClient.getQueryData<ActiveDownloads>(downloadsKey)?.downloads ?? [];
  return {
    hubRow: repo === undefined ? undefined : loraCard(repo, { failures: {}, phone: false }).word,
    listRow: files.length === 0 ? undefined : formatPercent(ownerFigure(files).percent),
    bar: runningPercent(files),
  };
}

describe('one owner, one figure', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setActivePinia(createPinia());
  });
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
  });

  it('is the same on a LoRA repo’s hub row, its row in the downloads list and the top bar, event after event and after a reload', () => {
    const { orpc, queryClient, listKey, downloadsKey } = setup();
    const run = useDownloadsRun();
    let id = 0;
    const send = (
      path: string,
      state: LoraDownloadEvent['state'],
      received: number,
      whole: { received: number; percent: number },
    ): void => {
      id += 1;
      const event: StudioEvent = {
        id,
        type: 'loras.download',
        at: AT,
        data: {
          repo: REPO,
          path,
          name: path,
          state,
          received,
          total: 100,
          percent: received,
          run: { total: 200, ...whole },
        },
      };
      applyEvent(queryClient, orpc, event, { run });
    };

    send('a', 'queued', 0, { received: 0, percent: 0 });
    send('b', 'queued', 0, { received: 0, percent: 0 });
    send('a', 'downloading', 60, { received: 60, percent: 30 });
    expect(figuresOf(queryClient, listKey, downloadsKey)).toEqual({
      hubRow: formatPercent(30),
      listRow: formatPercent(30),
      bar: 30,
    });

    // the first file lands, the second runs: the owner's figure goes on, never back to the second file's own
    send('a', 'downloaded', 100, { received: 100, percent: 50 });
    send('b', 'downloading', 30, { received: 130, percent: 65 });
    const figures = figuresOf(queryClient, listKey, downloadsKey);
    expect(figures).toEqual({
      hubRow: formatPercent(65),
      listRow: formatPercent(65),
      bar: 65,
    });

    // a reload: the list the studio answers is all the page has, and it says the same
    const server = queryClient.getQueryData<ActiveDownloads>(downloadsKey);
    const reloaded = new QueryClient();
    setActivePinia(createPinia());
    reloaded.setQueryData<ActiveDownloads>(downloadsKey, structuredClone(server));
    const after = figuresOf(reloaded, listKey, downloadsKey);
    expect([after.listRow, after.bar]).toEqual([figures.listRow, figures.bar]);
  });

  it('is the same on a multi-file helper model’s row and in the downloads list', () => {
    const whole = { received: 130, total: 200, percent: 65 };
    const event: HelperDownloadEvent = {
      id: 'upscaler:big.pth',
      name: 'one.bin',
      state: 'downloading',
      ...whole,
      run: whole,
    };
    const row = hubFileStateOf(event);
    const word =
      row === null
        ? undefined
        : hubFileSlot('upscaler:big.pth', { path: 'one.bin', bytes: 200, state: row }, false, {
            failures: {},
            phone: false,
          }).word;
    const listed: ActiveDownload = {
      catalog: 'helpers',
      id: event.id,
      name: event.name,
      state: 'downloading',
      ...whole,
      run: whole,
    };

    expect(word).toBe(formatPercent(ownerFigure([listed]).percent));
  });
});
