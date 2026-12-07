import { describe, expect, it } from 'vitest';
import { ref } from 'vue';

import {
  hubEmptyKind,
  joinPages,
  mapPagedRows,
  offersShowAll,
  usePagedList,
  waitsForFirst,
} from './hub-pages.ts';

import type { HubFetchState } from '@onart/contracts';
import type { InfiniteData } from '@tanstack/vue-query';

interface Row {
  repo: string;
  n: number;
}
interface Page {
  items: Row[];
  total: number;
}

const data = (): InfiniteData<Page> => ({
  pages: [
    {
      items: [
        { repo: 'a/one', n: 1 },
        { repo: 'a/two', n: 2 },
      ],
      total: 3,
    },
    { items: [{ repo: 'a/three', n: 3 }], total: 3 },
  ],
  pageParams: [undefined, 2],
});

describe('mapPagedRows', () => {
  it('keeps the data, the pages and the rows it did not change', () => {
    const before = data();
    const after = mapPagedRows<Row, Page>(before, (row) =>
      row.repo === 'a/three' ? { ...row, n: 30 } : row,
    );
    expect(after).not.toBe(before);
    expect(after?.pages[0]).toBe(before.pages[0]);
    expect(after?.pages[1]).not.toBe(before.pages[1]);
    expect(after?.pages[1]?.items[0]).toEqual({ repo: 'a/three', n: 30 });
    expect(after?.pages[1]?.total).toBe(3);
    expect(after?.pageParams).toBe(before.pageParams);
  });

  it('returns the very same data when no row changed, and leaves a cold query cold', () => {
    const before = data();
    expect(mapPagedRows<Row, Page>(before, (row) => row)).toBe(before);
    expect(mapPagedRows<Row, Page>(undefined, (row) => row)).toBeUndefined();
  });
});

describe('joinPages', () => {
  it('joins the pages in order and draws a repo two pages hold once, at its first place', () => {
    const first = data();
    const moved = { repo: 'a/two', n: 99 };
    const joined = joinPages<Row>(
      [first.pages[0] ?? { items: [] }, { items: [moved, { repo: 'a/three', n: 3 }] }],
      (row) => row.repo,
    );
    expect(joined.map((row) => row.repo)).toEqual(['a/one', 'a/two', 'a/three']);
    expect(joined[1]).toBe(first.pages[0]?.items[1]);
  });
});

describe('offersShowAll', () => {
  it('offers the way out of the user’s own cuts only', () => {
    expect(offersShowAll('search', undefined)).toBe(true);
    expect(offersShowAll('filters', false)).toBe(true);
    expect(offersShowAll('none', true)).toBe(true);
    expect(offersShowAll('none', false)).toBe(false);
    expect(offersShowAll('none', undefined)).toBe(false);
    expect(offersShowAll('network', true)).toBe(false);
  });
});

describe('hubEmptyKind', () => {
  const page = (fetch: HubFetchState) => ({ fetch });

  it('is the network’s only when offline with nothing cached', () => {
    expect(hubEmptyKind(page({ state: 'offline' }), 0, ['search'])).toBe('network');
    expect(
      hubEmptyKind(page({ state: 'offline', fetchedAt: '2026-10-19T10:00:00.000Z' }), 0, []),
    ).toBe('none');
  });

  it('says a search found nothing in the saved list while the network is away', () => {
    const saved = page({ state: 'offline', fetchedAt: '2026-10-19T10:00:00.000Z' });
    expect(hubEmptyKind(saved, 0, ['search'])).toBe('saved');
    expect(offersShowAll('saved', undefined)).toBe(true);
    expect(hubEmptyKind(page({ state: 'rate-limited' }), 0, ['search'])).toBe('search');
  });

  it('says a narrowed list found nothing, and an unnarrowed one is empty', () => {
    expect(hubEmptyKind(page({ state: 'fresh' }), 0, ['search'])).toBe('search');
    expect(hubEmptyKind(page({ state: 'fresh' }), 0, [])).toBe('none');
  });

  it('says a filtered list found nothing as the filters’, and a typed search wins over the filters', () => {
    expect(hubEmptyKind(page({ state: 'fresh' }), 0, ['filters'])).toBe('filters');
    expect(hubEmptyKind(page({ state: 'fresh' }), 0, ['search', 'filters'])).toBe('search');
    expect(hubEmptyKind(page({ state: 'fresh' }), 2, ['filters'])).toBe('none');
  });

  it('says the catalog has none installed when the toggle is on, whatever the tags, and a search still wins', () => {
    expect(hubEmptyKind(page({ state: 'fresh' }), 0, ['installed', 'filters'])).toBe('none');
    expect(hubEmptyKind(page({ state: 'fresh' }), 0, ['search', 'installed'])).toBe('search');
  });
});

describe('waitsForFirst', () => {
  it("waits while no answer came, or while the rows drawn are the previous choice's", () => {
    expect(waitsForFirst(true, false)).toBe(true);
    expect(waitsForFirst(false, true)).toBe(true);
  });

  it('rests once the choice in force is answered (a cached one at once)', () => {
    expect(waitsForFirst(false, false)).toBe(false);
  });
});

describe('usePagedList', () => {
  const asked = (placeholder: boolean) => {
    const held = ref<InfiniteData<Page> | undefined>(data());
    const isPlaceholderData = ref(placeholder);
    const list = usePagedList<Page>(
      {
        data: held,
        hasNextPage: ref(false),
        isFetchingNextPage: ref(false),
        isPlaceholderData,
        isPending: ref(false),
        isError: ref(false),
        fetchNextPage: () => Promise.resolve(),
        refetch: () => Promise.resolve(),
      },
      (row) => row.repo,
    );
    return { list, isPlaceholderData };
  };

  it('says the counts of an answer, and none while the pages held are the previous choice’s', () => {
    const { list, isPlaceholderData } = asked(false);
    expect(list.total.value).toBe(3);
    expect(list.first.value?.items).toHaveLength(2);
    isPlaceholderData.value = true;
    expect(list.total.value).toBe(0);
    expect(list.first.value).toBeUndefined();
    expect(list.held.value?.total).toBe(3);
    expect(list.rows.value).toHaveLength(3);
  });
});
