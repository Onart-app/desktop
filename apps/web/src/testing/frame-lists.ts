import type { StudioQueries } from '../shared/api/index.ts';
import type { CollectionId, Frame, ProjectId } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

/** The part of a `frames.list` input a gallery list is told apart by. */
export interface ListInput {
  projectId?: ProjectId;
  trashed?: boolean;
  collection?: CollectionId;
  vote?: 'like' | 'dislike' | 'not-dislike';
  author?: 'user' | 'agent';
  query?: string;
}

/**
 * The cached gallery lists of a test's query client: `listKey` is the key `useFramePages` makes for an input, `seed` fills a list
 * with pages of frames, `idsOf` reads the ids on its pages back. `client` is read at each call, so a test may make a new client
 * for every case; `page` is the page size the gallery asks for (`FRAME_PAGE`).
 */
export function makeFrameLists(orpc: StudioQueries, client: () => QueryClient, page: number) {
  const listKey = (input: ListInput) =>
    orpc.frames.list.key({ type: 'infinite', input: { ...input, limit: page } });
  const seed = (input: ListInput, ...pages: Frame[][]): void => {
    client().setQueryData(listKey(input), {
      pages: pages.map((items, i) => ({ items, nextCursor: i < pages.length - 1 ? 'more' : null })),
      pageParams: pages.map((_, i) => (i === 0 ? undefined : 'more')),
    });
  };
  const idsOf = (input: ListInput): string[][] =>
    (client().getQueryData<{ pages: { items: Frame[] }[] }>(listKey(input))?.pages ?? []).map(
      (page) => page.items.map((frame) => frame.id),
    );
  return { listKey, seed, idsOf };
}
