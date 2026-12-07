import { QueryClient } from '@tanstack/vue-query';
import { beforeEach, describe, expect, it } from 'vitest';
import { toValue } from 'vue';

import { createStudioQueries } from '../../shared/api/index.ts';
import { fakeFrame, fakeId, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { makeFrameLists } from '../../testing/frame-lists.ts';

import { applyFrameChanges } from './cache.ts';
import { FRAME_PAGE } from './queries.ts';

import type { Frame, ProjectId } from '@onart/contracts';

const orpc = createStudioQueries(makeFakeGallery().studio.client);
const PROJECT = fakeId('prj', 1) as ProjectId;

let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient();
});

const { listKey, seed, idsOf } = makeFrameLists(orpc, () => queryClient, FRAME_PAGE);

describe('the trash list places a frame by when it entered the trash', () => {
  const stale = (): boolean | undefined =>
    queryClient.getQueryState(listKey({ trashed: true }))?.isInvalidated;
  const trashedAt = (at: number): Frame =>
    fakeFrame({ projectId: PROJECT, status: 'trashed', trashedAt: at });

  it('stands first without a refetch, and a restore’s undo puts it first again', () => {
    const older = trashedAt(1000);
    const oldest = trashedAt(500);
    seed({ trashed: true }, [older, oldest]);
    const made = fakeFrame({ projectId: PROJECT });

    applyFrameChanges(queryClient, orpc, [{ ...made, status: 'trashed', trashedAt: 2000 }]);
    expect(idsOf({ trashed: true })).toEqual([[made.id, older.id, oldest.id]]);

    applyFrameChanges(queryClient, orpc, [{ ...older, status: 'active' }]);
    applyFrameChanges(queryClient, orpc, [{ ...older, trashedAt: 3000 }]);
    expect(idsOf({ trashed: true })).toEqual([[older.id, made.id, oldest.id]]);
    expect(stale()).toBe(false);
  });

  it('keeps a list marked stale marked after it places a frame', async () => {
    const older = trashedAt(1000);
    seed({ trashed: true }, [older]);
    await queryClient.invalidateQueries({
      queryKey: listKey({ trashed: true }),
      exact: true,
      refetchType: 'none',
    });
    const made = fakeFrame({ projectId: PROJECT });

    applyFrameChanges(queryClient, orpc, [{ ...made, status: 'trashed', trashedAt: 2000 }]);

    expect(idsOf({ trashed: true })).toEqual([[made.id, older.id]]);
    expect(stale()).toBe(true);
  });

  it('lands by its time on the page it belongs to, and last when the list is complete', () => {
    const [a, b, c] = [trashedAt(900), trashedAt(800), trashedAt(700)];
    seed({ trashed: true }, [a], [b], [c]);
    const between = {
      ...fakeFrame({ projectId: PROJECT }),
      status: 'trashed',
      trashedAt: 850,
    } as Frame;
    const last = {
      ...fakeFrame({ projectId: PROJECT }),
      status: 'trashed',
      trashedAt: 100,
    } as Frame;

    applyFrameChanges(queryClient, orpc, [between]);
    expect(idsOf({ trashed: true })).toEqual([[a.id], [between.id, b.id], [c.id]]);
    applyFrameChanges(queryClient, orpc, [last]);
    expect(idsOf({ trashed: true })).toEqual([[a.id], [between.id, b.id], [c.id, last.id]]);
    expect(stale()).toBe(false);
  });

  it('places a frame only in the trash list of its own workspace', () => {
    const [mine, theirs] = ['wsp_aaaaaaaaaa', 'wsp_bbbbbbbbbb'];
    const list = (workspaceId: string) =>
      orpc.frames.list.key({
        type: 'infinite',
        input: { trashed: true, workspaceId, limit: FRAME_PAGE } as never,
      });
    queryClient.setQueryData(toValue(orpc.projects.list.queryOptions().queryKey), [
      { id: PROJECT, workspaceId: mine },
    ]);
    for (const workspaceId of [mine, theirs]) {
      queryClient.setQueryData(list(workspaceId), {
        pages: [{ items: [], nextCursor: null }],
        pageParams: [undefined],
      });
    }
    const frame = trashedAt(2000);

    applyFrameChanges(queryClient, orpc, [frame]);

    const held = (workspaceId: string) =>
      queryClient
        .getQueryData<{ pages: { items: Frame[] }[] }>(list(workspaceId))
        ?.pages.flatMap((page) => page.items.map((item) => item.id));
    expect(held(mine)).toEqual([frame.id]);
    expect(held(theirs)).toEqual([]);
    expect(queryClient.getQueryState(list(theirs))?.isInvalidated).toBe(true);
  });

  it('asks the studio when the frame would land after a page not loaded yet', () => {
    const head = trashedAt(900);
    queryClient.setQueryData(listKey({ trashed: true }), {
      pages: [{ items: [head], nextCursor: 'more' }],
      pageParams: [undefined],
    });
    const old = {
      ...fakeFrame({ projectId: PROJECT }),
      status: 'trashed',
      trashedAt: 100,
    } as Frame;

    applyFrameChanges(queryClient, orpc, [old]);

    expect(idsOf({ trashed: true })).toEqual([[head.id]]);
    expect(stale()).toBe(true);
  });

  it('asks the studio for a frame that carries no time', () => {
    seed({ trashed: true }, [trashedAt(900)]);

    applyFrameChanges(queryClient, orpc, [
      { ...fakeFrame({ projectId: PROJECT }), status: 'trashed' },
    ]);

    expect(stale()).toBe(true);
  });
});
