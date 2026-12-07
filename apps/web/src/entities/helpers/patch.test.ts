import { QueryClient } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { fakeLorasStudio } from '../../testing/loras-studio.ts';
import { helperRow } from '../../testing/helper-row.ts';
import { applyHelperEvent } from './patch.ts';

import type { HelperDetail, HelperList, StudioEvent } from '@onart/contracts';
import type { InfiniteData } from '@tanstack/vue-query';

const REMACRI = helperRow();
const OTHER = helperRow({ id: 'upscaler:other.pth', file: 'other.pth', name: 'Other' });

const page = (items: HelperList['items']): HelperList => ({
  fetch: { state: 'fresh' },
  items,
  total: items.length,
  next: null,
  hidden: 0,
});

function setup() {
  const orpc = createStudioQueries(fakeLorasStudio([]).gallery.studio.client);
  const queryClient = new QueryClient();
  const pagesKey = orpc.helpers.list.key({ input: { sort: 'recommended' }, type: 'infinite' });
  const cellKey = orpc.helpers.list.key({ input: { limit: 50 }, type: 'query' });
  const detailKey = orpc.helpers.detail.key({ input: { id: REMACRI.id }, type: 'query' });
  queryClient.setQueryData<InfiniteData<HelperList, number | undefined>>(pagesKey, {
    pages: [page([REMACRI, OTHER])],
    pageParams: [undefined],
  });
  queryClient.setQueryData<HelperList>(cellKey, page([REMACRI, OTHER]));
  queryClient.setQueryData<HelperDetail>(detailKey, {
    ...REMACRI,
    fetch: { state: 'fresh' },
  } as HelperDetail);
  return { orpc, queryClient, pagesKey, cellKey, detailKey };
}

const event = (state: 'queued' | 'downloading' | 'downloaded' | 'failed' | 'cancelled') =>
  ({
    id: 1,
    type: 'helpers.download',
    at: '2026-11-12T10:00:00.000Z',
    data: { id: REMACRI.id, name: REMACRI.file, state, received: 20, total: 80, percent: 25 },
  }) as StudioEvent;

describe('applyHelperEvent', () => {
  it('writes a tick into the cached rows and the detail without refetching any list; the other rows keep their identity', () => {
    const { orpc, queryClient, pagesKey, cellKey, detailKey } = setup();
    const before = queryClient.getQueryData<HelperList>(cellKey);

    applyHelperEvent(queryClient, orpc, event('downloading'), undefined);

    const want = { state: 'downloading', received: 20, total: 80, percent: 25 };
    const cell = queryClient.getQueryData<HelperList>(cellKey);
    expect(cell?.items[0]?.state).toEqual(want);
    expect(cell?.items[1]).toBe(before?.items[1]);
    expect(
      queryClient.getQueryData<InfiniteData<HelperList>>(pagesKey)?.pages[0]?.items[0]?.state,
    ).toEqual(want);
    expect(queryClient.getQueryData<HelperDetail>(detailKey)?.state).toEqual(want);
    for (const key of [pagesKey, cellKey, detailKey]) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }
  });

  it.each(['downloaded', 'failed', 'cancelled'] as const)(
    'reads the helper queries again when a file ends (%s), and hands the event to the notes',
    (state) => {
      const { orpc, queryClient, pagesKey, cellKey } = setup();
      const note = vi.fn();

      applyHelperEvent(queryClient, orpc, event(state), { note });

      expect(queryClient.getQueryState(pagesKey)?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(cellKey)?.isInvalidated).toBe(true);
      expect(note).toHaveBeenCalledOnce();
    },
  );
});
