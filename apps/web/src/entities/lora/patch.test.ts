import { QueryClient, QueryObserver } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { fakeLorasStudio, hubDetail, hubRepo, mib } from '../../testing/loras-studio.ts';
import { until } from '../../testing/until.ts';
import { applyLoraEvent } from './patch.ts';
import { useLoraDownloadsStore } from './stores.ts';

import type { HubDetail, HubList, LoraDownloadEvent } from '@onart/contracts';
import type { InfiniteData } from '@tanstack/vue-query';
import { createPinia, setActivePinia } from 'pinia';

const AT = '2026-10-18T11:30:00.000Z';
const REPO = 'acme/x';

function setup() {
  const studio = fakeLorasStudio([hubRepo(REPO), hubRepo('zed/y')]);
  const orpc = createStudioQueries(studio.gallery.studio.client);
  const queryClient = new QueryClient();
  const listKey = orpc.loras.hubList.key({
    input: { model: 'qwen-image-2.1', sort: 'popular' },
    type: 'infinite',
  });
  const detailKey = orpc.loras.hubDetail.key({
    input: { model: 'qwen-image-2.1', repo: REPO },
    type: 'query',
  });
  queryClient.setQueryData<InfiniteData<HubList, number | undefined>>(listKey, {
    pages: [
      structuredClone({
        fetch: studio.hub.fetch,
        items: studio.hub.items,
        total: 3,
        next: 2,
        hidden: 0,
      }),
      { fetch: studio.hub.fetch, items: [hubRepo('page/two')], total: 3, next: null, hidden: 0 },
    ],
    pageParams: [undefined, 2],
  });
  queryClient.setQueryData<HubDetail>(detailKey, hubDetail(hubRepo(REPO)));
  return { orpc, queryClient, listKey, detailKey };
}

/** The state of the `index`th file of the list (its first file) in the cache under `key`. */
const listedState = (queryClient: QueryClient, key: readonly unknown[], index: number) =>
  queryClient.getQueryData<InfiniteData<HubList>>(key)?.pages[0]?.items[index]?.files?.[0]?.state;

const event = (state: LoraDownloadEvent['state'], received = 0, repo = REPO) =>
  ({
    id: 1,
    type: 'loras.download',
    at: AT,
    data: {
      repo,
      path: 'lora.safetensors',
      name: 'hf\\x',
      state,
      received,
      total: mib(295),
      percent: 42,
      run: { received, total: mib(295), percent: 42 },
    },
  }) as never;

describe('applyLoraEvent: loras.download', () => {
  it('patches the loaded pages in place: a page or a row of no such repo keeps its identity', () => {
    const { orpc, queryClient, listKey } = setup();
    const before = queryClient.getQueryData<InfiniteData<HubList>>(listKey);
    applyLoraEvent(queryClient, orpc, event('downloading', mib(100)), undefined);
    const after = queryClient.getQueryData<InfiniteData<HubList>>(listKey);
    expect(after).not.toBe(before);
    expect(after?.pages[1]).toBe(before?.pages[1]);
    expect(after?.pages[0]?.items[1]).toBe(before?.pages[0]?.items[1]);
    expect(after?.pages[0]?.items[0]).not.toBe(before?.pages[0]?.items[0]);
    applyLoraEvent(queryClient, orpc, event('downloading', mib(100), 'nobody/here'), undefined);
    expect(queryClient.getQueryData(listKey)).toBe(after);
  });

  it('writes queued and downloading into the file’s state in the list and the detail, without refetching', () => {
    const { orpc, queryClient, listKey, detailKey } = setup();
    applyLoraEvent(queryClient, orpc, event('queued'), undefined);
    expect(listedState(queryClient, listKey, 0)).toEqual({
      state: 'queued',
    });
    applyLoraEvent(queryClient, orpc, event('downloading', mib(100)), undefined);
    const expected = { state: 'downloading', received: mib(100), total: mib(295), percent: 42 };
    expect(listedState(queryClient, listKey, 0)).toEqual(expected);
    expect(queryClient.getQueryData<HubDetail>(detailKey)?.files[0]?.state).toEqual(expected);
    // the other repo is left alone
    expect(listedState(queryClient, listKey, 1)).toEqual({
      state: 'missing',
    });
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
  });

  it('leaves a cold cache cold and a repo it does not hold alone', () => {
    const { orpc, queryClient, listKey } = setup();
    applyLoraEvent(queryClient, orpc, event('queued', 0, 'nobody/else'), undefined);
    expect([0, 1].map((index) => listedState(queryClient, listKey, index))).toEqual([
      { state: 'missing' },
      { state: 'missing' },
    ]);
    const cold = new QueryClient();
    applyLoraEvent(cold, orpc, event('queued'), undefined);
    expect(cold.getQueryCache().getAll()).toEqual([]);
  });

  it.each(['downloaded', 'failed', 'cancelled'] as const)('refetches the lists on %s', (state) => {
    const { orpc, queryClient, listKey, detailKey } = setup();
    applyLoraEvent(queryClient, orpc, event(state), undefined);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(detailKey)?.isInvalidated).toBe(true);
  });

  it('refetches the catalog only when the file arrived', () => {
    const { orpc, queryClient } = setup();
    const catalogKey = orpc.loras.list.key({ input: { model: 'qwen-image-2.1' }, type: 'query' });
    queryClient.setQueryData(catalogKey, []);
    applyLoraEvent(queryClient, orpc, event('failed'), undefined);
    expect(queryClient.getQueryState(catalogKey)?.isInvalidated).toBe(false);
    applyLoraEvent(queryClient, orpc, event('downloaded'), undefined);
    expect(queryClient.getQueryState(catalogKey)?.isInvalidated).toBe(true);
  });

  it('hands every event to the session’s notes', () => {
    const { orpc, queryClient } = setup();
    const note = vi.fn();
    applyLoraEvent(queryClient, orpc, event('queued'), { note });
    expect(note).toHaveBeenCalledOnce();
  });
});

describe('applyLoraEvent: loras.hub', () => {
  it('refetches that model’s list and details and nothing else', () => {
    const { orpc, queryClient, listKey, detailKey } = setup();
    const otherKey = orpc.loras.hubList.key({ input: { model: 'other' }, type: 'query' });
    queryClient.setQueryData(otherKey, { fetch: { state: 'fresh' }, items: [] });
    applyLoraEvent(
      queryClient,
      orpc,
      { id: 2, type: 'loras.hub', at: AT, data: { model: 'qwen-image-2.1' } } as never,
      undefined,
    );
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(detailKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(otherKey)?.isInvalidated).toBe(false);
  });

  it('joins a list request already on its way, so opening the tab sends one `hubList`, not two within milliseconds', async () => {
    const { orpc, queryClient } = setup();
    const key = orpc.loras.hubList.key({ input: { model: 'qwen-image-2.1' }, type: 'query' });
    let calls = 0;
    let answer: (() => void) | undefined;
    const observer = new QueryObserver(queryClient, {
      queryKey: key,
      queryFn: () => {
        calls += 1;
        return new Promise<string>((resolve) => {
          answer = () => {
            resolve('rows');
          };
        });
      },
    });
    const stop = observer.subscribe(() => undefined);
    expect(calls).toBe(1);
    // the fill's first notice arrives while the first request is still out
    applyLoraEvent(
      queryClient,
      orpc,
      { id: 2, type: 'loras.hub', at: AT, data: { model: 'qwen-image-2.1' } } as never,
      undefined,
    );
    expect(calls).toBe(1);
    answer?.();
    await until(() => {
      expect(queryClient.getQueryData(key)).toBe('rows');
    });
    // a notice after the answer reads the list again
    applyLoraEvent(
      queryClient,
      orpc,
      { id: 3, type: 'loras.hub', at: AT, data: { model: 'qwen-image-2.1' } } as never,
      undefined,
    );
    await until(() => {
      expect(calls).toBe(2);
    });
    stop();
  });
});

describe('useLoraDownloadsStore', () => {
  const data = (
    state: LoraDownloadEvent['state'],
    error?: LoraDownloadEvent['error'],
  ): LoraDownloadEvent => ({
    repo: REPO,
    path: 'lora.safetensors',
    name: 'hf\\x',
    state,
    received: 0,
    total: 1,
    percent: 0,
    run: { received: 0, total: 1, percent: 0 },
    ...(error === undefined ? {} : { error }),
  });

  it('keeps the last failure of a file until it is queued again, and counts the arrivals', () => {
    setActivePinia(createPinia());
    const store = useLoraDownloadsStore();
    store.note(data('failed', { reason: 'network', message: 'x' }));
    expect(Object.values(store.failures)).toEqual([{ reason: 'network', message: 'x' }]);
    store.note(data('failed'));
    expect(Object.values(store.failures)).toEqual([{ reason: 'other', message: '' }]);
    store.note(data('queued'));
    expect(store.failures).toEqual({});
    expect(store.downloaded.seq).toBe(0);
    store.note(data('downloaded'));
    store.note(data('downloaded'));
    expect(store.downloaded).toEqual({ seq: 2, name: 'hf\\x' });
  });
});
