import { QueryClient } from '@tanstack/vue-query';
import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { llmDetail, llmFile, llmRepo, mib, stoppedServer } from '../../testing/llm-catalog.ts';
import { fakeLlmStudio } from '../../testing/llm-studio.ts';
import { applyLlmEvent } from './patch.ts';
import { useLlmDownloadsStore } from './stores.ts';

import type { InfiniteData } from '@tanstack/vue-query';
import type { LlmDownloadEvent, LlmHubDetail, LlmHubList, LlmServerStatus } from '@onart/contracts';

const AT = '2026-10-19T11:30:00.000Z';
const REPO = 'unsloth/q';
const PATH = 'q-Q6_K.gguf';

function setup() {
  const studio = fakeLlmStudio();
  const orpc = createStudioQueries(studio.gallery.studio.client);
  const queryClient = new QueryClient();
  const repo = llmRepo(REPO, { recommended: llmFile(PATH, { recommended: true }) });
  const listKey = orpc.llm.hubList.key({ input: { sort: 'recommended' }, type: 'infinite' });
  const detailKey = orpc.llm.hubDetail.key({ input: { repo: REPO }, type: 'query' });
  queryClient.setQueryData<InfiniteData<LlmHubList, number | undefined>>(listKey, {
    pages: [
      {
        fetch: { state: 'fresh' },
        gpu: { totalMb: 12_288 },
        ramMb: 65_536,
        items: [repo, llmRepo('zed/other')],
        total: 3,
        next: 2,
        hidden: 0,
      },
      {
        fetch: { state: 'fresh' },
        gpu: { totalMb: 12_288 },
        ramMb: 65_536,
        items: [llmRepo('page/two')],
        total: 3,
        next: null,
        hidden: 0,
      },
    ],
    pageParams: [undefined, 2],
  });
  const detail = llmDetail(repo, {
    quants: [llmFile(PATH, { recommended: true }), llmFile('q-Q4_K_M.gguf')],
  });
  queryClient.setQueryData<LlmHubDetail>(detailKey, detail);
  return { orpc, queryClient, listKey, detailKey };
}

/** The data of an `llm.download` event of the file `PATH` (of `repo`, a `model` unless told otherwise). */
const downloadData = (
  state: LlmDownloadEvent['state'],
  over?: Partial<LlmDownloadEvent>,
): LlmDownloadEvent => ({
  repo: REPO,
  path: PATH,
  name: 'hf\\x',
  role: 'model',
  state,
  received: 0,
  total: mib(3300),
  percent: 42,
  run: { received: 0, total: mib(3300), percent: 42 },
  ...over,
});
function download(state: LlmDownloadEvent['state'], over?: Partial<LlmDownloadEvent>): never {
  return { id: 1, type: 'llm.download', at: AT, data: downloadData(state, over) } as never;
}

describe('applyLlmEvent: llm.download', () => {
  /** The state of the first repo's recommended quant in the cached list. */
  const listed = (queryClient: QueryClient, key: readonly unknown[], index = 0) =>
    queryClient.getQueryData<InfiniteData<LlmHubList>>(key)?.pages[0]?.items[index]?.recommended
      ?.state;
  /** The state of the first quant of the cached card. */
  const carded = (queryClient: QueryClient, key: readonly unknown[], index = 0) =>
    queryClient.getQueryData<LlmHubDetail>(key)?.quants[index]?.state;

  it("writes queued and downloading into the file's state in the list, without refetching", () => {
    const { orpc, queryClient, listKey } = setup();
    const refetch = vi.spyOn(queryClient, 'invalidateQueries');
    applyLlmEvent(queryClient, orpc, download('queued'), undefined);
    expect(listed(queryClient, listKey)).toEqual({ state: 'queued' });
    applyLlmEvent(queryClient, orpc, download('downloading', { received: mib(1000) }), undefined);
    expect(listed(queryClient, listKey)).toEqual({
      state: 'downloading',
      received: mib(1000),
      total: mib(3300),
      percent: 42,
    });
    // another repo is left alone
    expect(listed(queryClient, listKey, 1)).toEqual({ state: 'missing' });
    expect(refetch).not.toHaveBeenCalled();
  });

  it('writes the event’s run as the repo’s own download, the figure of the whole repo and not of the file', () => {
    const { orpc, queryClient, listKey } = setup();
    const run = { received: mib(1500), total: mib(6600), percent: 22 };
    applyLlmEvent(
      queryClient,
      orpc,
      download('downloading', { received: mib(1000), run }),
      undefined,
    );
    const row = queryClient.getQueryData<InfiniteData<LlmHubList>>(listKey)?.pages[0]?.items[0];
    expect(row?.download).toEqual(run);
  });

  it('patches the loaded pages in place: a page or a row of no such repo keeps its identity, so it is not drawn again', () => {
    const { orpc, queryClient, listKey } = setup();
    const before = queryClient.getQueryData<InfiniteData<LlmHubList>>(listKey);
    applyLlmEvent(queryClient, orpc, download('downloading'), undefined);
    const after = queryClient.getQueryData<InfiniteData<LlmHubList>>(listKey);
    expect(after).not.toBe(before);
    expect(after?.pages[1]).toBe(before?.pages[1]);
    expect(after?.pages[0]?.items[1]).toBe(before?.pages[0]?.items[1]);
    expect(after?.pages[0]?.items[0]).not.toBe(before?.pages[0]?.items[0]);
    // a repo no loaded page holds changes nothing at all
    applyLlmEvent(queryClient, orpc, download('downloading', { repo: 'nobody/here' }), undefined);
    expect(queryClient.getQueryData(listKey)).toBe(after);
  });

  it("writes it into the quant of the card, and leaves the card's other quants alone", () => {
    const { orpc, queryClient, detailKey } = setup();
    applyLlmEvent(queryClient, orpc, download('queued'), undefined);
    expect(carded(queryClient, detailKey)).toEqual({ state: 'queued' });
    expect(carded(queryClient, detailKey, 1)).toEqual({ state: 'missing' });
  });

  it('patches the card of the right repo only, and nothing in a cold cache', () => {
    const { orpc, queryClient, detailKey } = setup();
    applyLlmEvent(queryClient, orpc, download('queued', { repo: 'zed/other' }), undefined);
    expect(queryClient.getQueryData<LlmHubDetail>(detailKey)?.quants[0]?.state).toEqual({
      state: 'missing',
    });
    const cold = new QueryClient();
    applyLlmEvent(cold, orpc, download('queued'), undefined);
    expect(cold.getQueryCache().getAll()).toEqual([]);
  });

  it('refetches the hub when a file ends and the models too once it arrived', () => {
    const { orpc, queryClient } = setup();
    const refetch = vi.spyOn(queryClient, 'invalidateQueries');
    applyLlmEvent(queryClient, orpc, download('failed'), undefined);
    expect(refetch).toHaveBeenCalledTimes(3);
    expect(refetch).not.toHaveBeenCalledWith({ queryKey: orpc.llm.installed.key() });
    refetch.mockClear();
    applyLlmEvent(queryClient, orpc, download('downloaded'), undefined);
    expect(refetch).toHaveBeenCalledWith({ queryKey: orpc.llm.installed.key() });
    expect(refetch).toHaveBeenCalledWith({ queryKey: orpc.llm.hubList.key() });
  });

  it('hands every event to the notes', () => {
    const { orpc, queryClient } = setup();
    const seen: string[] = [];
    applyLlmEvent(queryClient, orpc, download('queued'), {
      note: (event) => seen.push(event.state),
    });
    expect(seen).toEqual(['queued']);
  });
});

describe('applyLlmEvent: llm.server and llm.hub', () => {
  it("writes the server's status into its query", () => {
    const { orpc, queryClient } = setup();
    const status = stoppedServer({ state: 'starting' });
    applyLlmEvent(
      queryClient,
      orpc,
      { id: 2, type: 'llm.server', at: AT, data: status } as never,
      undefined,
    );
    expect(
      queryClient.getQueryData<LlmServerStatus>(orpc.llm.server.key({ type: 'query' })),
    ).toEqual(status);
  });

  it('refetches the list and the cards when the studio has read more, and the models when the disk changed', () => {
    const { orpc, queryClient } = setup();
    const refetch = vi.spyOn(queryClient, 'invalidateQueries');
    applyLlmEvent(
      queryClient,
      orpc,
      { id: 3, type: 'llm.hub', at: AT, data: { what: 'list' } } as never,
      undefined,
    );
    expect(refetch).toHaveBeenCalledTimes(3);
    expect(refetch).toHaveBeenCalledWith({ queryKey: orpc.llm.hubFacets.key() });
    refetch.mockClear();
    applyLlmEvent(
      queryClient,
      orpc,
      { id: 4, type: 'llm.hub', at: AT, data: { what: 'installed' } } as never,
      undefined,
    );
    expect(refetch).toHaveBeenCalledWith({ queryKey: orpc.llm.installed.key() });
    expect(refetch).toHaveBeenCalledTimes(4);
  });

  it('ignores every other event', () => {
    const { orpc, queryClient } = setup();
    const refetch = vi.spyOn(queryClient, 'invalidateQueries');
    applyLlmEvent(
      queryClient,
      orpc,
      { id: 5, type: 'settings.changed', at: AT, data: {} } as never,
      undefined,
    );
    expect(refetch).not.toHaveBeenCalled();
  });
});

describe('the stores', () => {
  it('keeps the last failure of a file until it is queued again, and counts model arrivals only', () => {
    setActivePinia(createPinia());
    const downloads = useLlmDownloadsStore();
    const event = (state: LlmDownloadEvent['state'], role: 'model' | 'projector' = 'model') =>
      downloadData(state, { role });
    downloads.note({ ...event('failed'), error: { reason: 'http', message: 'x' } });
    expect(Object.values(downloads.failures)).toEqual([{ reason: 'http', message: 'x' }]);
    downloads.note(event('queued'));
    expect(downloads.failures).toEqual({});
    downloads.note(event('downloaded', 'projector'));
    expect(downloads.downloaded.seq).toBe(0);
    downloads.note(event('downloaded'));
    downloads.note(event('downloaded'));
    expect(downloads.downloaded).toEqual({ seq: 2, name: 'hf\\x' });
    downloads.note(event('failed'));
    expect(Object.values(downloads.failures)).toEqual([{ reason: 'other', message: '' }]);
  });
});
