import { QueryClient } from '@tanstack/vue-query';
import { beforeEach, describe, expect, it } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { fakeFrame, fakeId, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { makeFrameLists } from '../../testing/frame-lists.ts';
import { putCreatedFrame, swapMain } from './cache.ts';
import { FRAME_PAGE } from './queries.ts';

import type { Frame, ProjectId } from '@onart/contracts';

const orpc = createStudioQueries(makeFakeGallery().studio.client);
const PROJECT = fakeId('prj', 1) as ProjectId;
const OTHER = fakeId('prj', 2) as ProjectId;

let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient();
});
const { listKey, seed, idsOf } = makeFrameLists(orpc, () => queryClient, FRAME_PAGE);

describe('the cards in the lists', () => {
  it('puts a new main in the place of the card’s tile, in every list that holds it, keeping the pages', () => {
    const old = fakeFrame({ projectId: PROJECT });
    const other = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT }, [other, old], [fakeFrame({ projectId: PROJECT })]);
    seed({}, [old]);
    seed({ projectId: OTHER }, []);
    const made = fakeFrame({ projectId: PROJECT, cardId: old.id, versionCount: 2 });

    putCreatedFrame(queryClient, orpc, made);

    expect(idsOf({ projectId: PROJECT })[0]).toEqual([other.id, made.id]);
    expect(idsOf({ projectId: PROJECT })).toHaveLength(2);
    expect(idsOf({})).toEqual([[made.id]]);
    expect(idsOf({ projectId: OTHER })).toEqual([[]]);
  });

  it('puts a card of its own on top, and leaves a list that has not the card alone', () => {
    const old = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT }, [old]);
    putCreatedFrame(
      queryClient,
      orpc,
      fakeFrame({ projectId: PROJECT, cardId: fakeId('crd', 99), versionCount: 2 }),
    );
    expect(idsOf({ projectId: PROJECT })).toEqual([[old.id]]);
    const made = fakeFrame({ projectId: PROJECT });
    putCreatedFrame(queryClient, orpc, made);
    expect(idsOf({ projectId: PROJECT })).toEqual([[made.id, old.id]]);
  });

  it('puts the first frame of a card its request founded on top: its main is the card’s only row', () => {
    const old = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT }, [old]);
    const first = fakeFrame({ projectId: PROJECT, cardId: fakeId('crd', 99) });
    putCreatedFrame(queryClient, orpc, first);
    expect(idsOf({ projectId: PROJECT })).toEqual([[first.id, old.id]]);
  });

  it('only counts a version that is not the main', () => {
    const root = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT }, [root]);
    const version = fakeFrame({ projectId: PROJECT, cardId: root.id, main: false });
    putCreatedFrame(queryClient, orpc, version);
    putCreatedFrame(queryClient, orpc, { ...version, id: fakeId('frm', 900) as Frame['id'] });
    const tile = queryClient.getQueryData<{ pages: { items: Frame[] }[] }>(
      listKey({ projectId: PROJECT }),
    )?.pages[0]?.items[0];
    expect(tile?.id).toBe(root.id);
    expect(tile?.versionCount).toBe(3);
  });

  it('swaps in the main a setMain made, and drops the tile from a list whose filter refuses it', () => {
    const root = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT }, [root]);
    seed({ projectId: PROJECT, author: 'user' }, [root]);
    const next = fakeFrame({
      projectId: PROJECT,
      cardId: root.id,
      author: 'agent:claude',
      versionCount: 2,
    });

    swapMain(queryClient, orpc, next);

    expect(idsOf({ projectId: PROJECT })).toEqual([[next.id]]);
    expect(idsOf({ projectId: PROJECT, author: 'user' })).toEqual([[]]);
  });

  it('leaves a trashed card’s tile alone', () => {
    const root = fakeFrame({ projectId: PROJECT, status: 'trashed' });
    seed({ projectId: PROJECT, trashed: true }, [root]);
    swapMain(queryClient, orpc, fakeFrame({ projectId: PROJECT, cardId: root.id }));
    expect(idsOf({ projectId: PROJECT, trashed: true })).toEqual([[root.id]]);
  });
});
