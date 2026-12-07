import { QueryClient } from '@tanstack/vue-query';
import { beforeEach, describe, expect, it } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { fakeFrame, fakeId, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { makeFrameLists } from '../../testing/frame-lists.ts';

import type { ListInput } from '../../testing/frame-lists.ts';
import { applyFrameChanges, prependFrame } from './cache.ts';
import { FRAME_PAGE } from './queries.ts';

import type { CollectionId, Frame, ProjectId } from '@onart/contracts';

const orpc = createStudioQueries(makeFakeGallery().studio.client);
const PROJECT = fakeId('prj', 1) as ProjectId;
const OTHER = fakeId('prj', 2) as ProjectId;

let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient();
});

/** The corners of a cached `turns.list` feed these tests read. */
interface FeedView {
  pages: {
    items: {
      note?: { frames: { comment: string | null }[] };
      frames?: { comment: string | null }[];
      notes?: { frames: { comment: string | null }[] }[];
    }[];
  }[];
}

const { listKey, seed, idsOf } = makeFrameLists(orpc, () => queryClient, FRAME_PAGE);

describe('prependFrame', () => {
  it('puts a new frame on top of the first page of the lists it belongs to', () => {
    const old = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT }, [old], []);
    seed({ projectId: OTHER }, []);
    seed({ projectId: PROJECT, vote: 'like' }, []);
    const made = fakeFrame({ projectId: PROJECT });

    prependFrame(queryClient, orpc, made);

    expect(idsOf({ projectId: PROJECT })).toEqual([[made.id, old.id], []]);
    expect(idsOf({ projectId: OTHER })).toEqual([[]]);
    expect(idsOf({ projectId: PROJECT, vote: 'like' })).toEqual([[]]);
  });

  it('adds a liked frame to a liked list and to the all-projects list, but not twice', () => {
    seed({ vote: 'like' }, []);
    seed({ projectId: PROJECT, vote: 'like' }, []);
    const made = fakeFrame({ projectId: PROJECT, vote: 'like' });

    prependFrame(queryClient, orpc, made);
    prependFrame(queryClient, orpc, made);

    expect(idsOf({ vote: 'like' })).toEqual([[made.id]]);
    expect(idsOf({ projectId: PROJECT, vote: 'like' })).toEqual([[made.id]]);
  });

  it('ignores a trashed frame and a list that was never loaded', () => {
    seed({ projectId: PROJECT }, []);
    prependFrame(queryClient, orpc, fakeFrame({ projectId: PROJECT, status: 'trashed' }));
    expect(idsOf({ projectId: PROJECT })).toEqual([[]]);
    expect(() => {
      prependFrame(queryClient, orpc, fakeFrame({ projectId: PROJECT }));
    }).not.toThrow();
    expect(idsOf({ projectId: OTHER })).toEqual([]);
  });
});

describe('applyFrameChanges', () => {
  it('replaces a changed frame in place and leaves the other pages as they were', () => {
    const a = fakeFrame({ projectId: PROJECT });
    const b = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT }, [a], [b]);
    const second = queryClient.getQueryData<{ pages: { items: Frame[] }[] }>(
      listKey({ projectId: PROJECT }),
    )?.pages[1];

    applyFrameChanges(queryClient, orpc, [{ ...a, vote: 'like' }]);

    const data = queryClient.getQueryData<{ pages: { items: Frame[] }[] }>(
      listKey({ projectId: PROJECT }),
    );
    expect(data?.pages[0]?.items[0]?.vote).toBe('like');
    expect(data?.pages[1]?.items).toBe(second?.items);
  });

  it('keeps a list marked stale (a reorder, a restore) stale: a write that changes nothing is skipped, one that changes it marks it again', async () => {
    const a = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT }, [a]);
    const key = listKey({ projectId: PROJECT });
    await queryClient.invalidateQueries({ queryKey: key, exact: true, refetchType: 'none' });
    const stale = (): boolean | undefined => queryClient.getQueryState(key)?.isInvalidated;
    expect(stale()).toBe(true);

    // a frame no list holds, a frame already on top: the lists do not change
    applyFrameChanges(queryClient, orpc, [{ ...fakeFrame({ projectId: OTHER }), vote: 'like' }]);
    prependFrame(queryClient, orpc, a);
    expect(stale()).toBe(true);

    applyFrameChanges(queryClient, orpc, [{ ...a, vote: 'like' }]);
    expect(idsOf({ projectId: PROJECT })).toEqual([[a.id]]);
    expect(stale()).toBe(true);
  });

  it('drops a trashed frame everywhere, and an unliked one from the liked lists only', () => {
    const a = fakeFrame({ projectId: PROJECT, vote: 'like' });
    const b = fakeFrame({ projectId: PROJECT, vote: 'like' });
    seed({ projectId: PROJECT }, [a, b]);
    seed({ projectId: PROJECT, vote: 'like' }, [a, b]);
    seed({ vote: 'like' }, [a, b]);

    applyFrameChanges(queryClient, orpc, [{ ...a, vote: undefined }]);
    expect(idsOf({ projectId: PROJECT })).toEqual([[a.id, b.id]]);
    expect(idsOf({ projectId: PROJECT, vote: 'like' })).toEqual([[b.id]]);
    expect(idsOf({ vote: 'like' })).toEqual([[b.id]]);

    applyFrameChanges(queryClient, orpc, [{ ...b, status: 'trashed' }]);
    expect(idsOf({ projectId: PROJECT })).toEqual([[a.id]]);
    expect(idsOf({ vote: 'like' })).toEqual([[]]);
  });

  describe('a list a changed frame now belongs to', () => {
    const stale = (input: ListInput): boolean | undefined =>
      queryClient.getQueryState(listKey(input))?.isInvalidated;

    it('is asked again after a dislike: the cached «Дизлайкнуті» without the frame, the others as they were', () => {
      const x = fakeFrame({ projectId: PROJECT });
      const y = fakeFrame({ projectId: PROJECT, vote: 'dislike' });
      seed({ projectId: PROJECT, vote: 'dislike' }, [y]);
      seed({ projectId: PROJECT, vote: 'like' }, []);
      seed({ projectId: PROJECT }, [x, y]);

      applyFrameChanges(queryClient, orpc, [{ ...x, vote: 'dislike' }]);

      expect(stale({ projectId: PROJECT, vote: 'dislike' })).toBe(true);
      expect(idsOf({ projectId: PROJECT, vote: 'dislike' })).toEqual([[y.id]]);
      expect(stale({ projectId: PROJECT, vote: 'like' })).toBe(false);
      expect(stale({ projectId: PROJECT })).toBe(false);
    });

    it('is asked again after a like: the cached «Вподобані» of the project and of every project', () => {
      const x = fakeFrame({ projectId: PROJECT });
      seed({ projectId: PROJECT, vote: 'like' }, []);
      seed({ vote: 'like' }, []);
      seed({ projectId: OTHER, vote: 'like' }, []);

      applyFrameChanges(queryClient, orpc, [{ ...x, vote: 'like' }]);

      expect(stale({ projectId: PROJECT, vote: 'like' })).toBe(true);
      expect(stale({ vote: 'like' })).toBe(true);
      expect(stale({ projectId: OTHER, vote: 'like' })).toBe(false);
    });

    it('is asked again when the dislike is taken back: «Усі + Вподобані» gets the frame', () => {
      const x = fakeFrame({ projectId: PROJECT, vote: 'dislike' });
      seed({ projectId: PROJECT, vote: 'not-dislike' }, []);
      seed({ projectId: PROJECT, vote: 'dislike' }, [x]);

      applyFrameChanges(queryClient, orpc, [{ ...x, vote: undefined }]);

      expect(stale({ projectId: PROJECT, vote: 'not-dislike' })).toBe(true);
      expect(idsOf({ projectId: PROJECT, vote: 'dislike' })).toEqual([[]]);
    });
  });

  it('keeps the vote in the groups and takes a trashed frame out of them', () => {
    const turnKey = orpc.turns.list.key({
      type: 'infinite',
      input: { projectId: PROJECT, limit: 20 },
    });
    const frame = (id: string, liked: boolean) => ({
      id,
      status: 'active',
      ...(liked ? { vote: 'like' } : {}),
      comment: null,
      width: 10,
      height: 10,
    });
    queryClient.setQueryData(turnKey, {
      pages: [
        {
          items: [
            {
              turn: {},
              jobs: [],
              notes: [],
              frames: [frame('frm_a', false), frame('frm_b', false)],
            },
          ],
          nextCursor: null,
        },
      ],
      pageParams: [undefined],
    });
    const base = fakeFrame({ projectId: PROJECT });

    applyFrameChanges(queryClient, orpc, [
      { ...base, id: 'frm_a', vote: 'like' },
      { ...base, id: 'frm_b', status: 'trashed' },
    ]);

    const data = queryClient.getQueryData<{
      pages: { items: { frames: { id: string; vote?: string }[] }[] }[];
    }>(turnKey);
    expect(data?.pages[0]?.items[0]?.frames).toEqual([
      { id: 'frm_a', status: 'active', vote: 'like', comment: null, width: 10, height: 10 },
    ]);
  });

  it('keeps the vote in an upload’s group and takes a trashed frame out of it', () => {
    const turnKey = orpc.turns.list.key({
      type: 'infinite',
      input: { projectId: PROJECT, limit: 20 },
    });
    const frame = (id: string) => ({
      id,
      status: 'active',
      comment: null,
      width: 10,
      height: 10,
    });
    queryClient.setQueryData(turnKey, {
      pages: [
        {
          items: [
            {
              kind: 'import',
              upload: { id: 'trn_up', kind: 'import', author: 'user', createdAt: 'x', count: 2 },
              frames: [frame('frm_a'), frame('frm_b')],
            },
          ],
          nextCursor: null,
        },
      ],
      pageParams: [undefined],
    });
    const base = fakeFrame({ projectId: PROJECT });

    // the feed's other entries (a note) keep working beside it
    applyFrameChanges(queryClient, orpc, [
      { ...base, id: 'frm_a', vote: 'like', comment: 'keep' },
      { ...base, id: 'frm_b', status: 'trashed' },
    ]);

    const data = queryClient.getQueryData<{
      pages: { items: { frames: { id: string; vote?: string; comment: string | null }[] }[] }[];
    }>(turnKey);
    expect(data?.pages[0]?.items[0]?.frames).toEqual([
      { id: 'frm_a', status: 'active', vote: 'like', comment: 'keep', width: 10, height: 10 },
    ]);
  });

  describe('a comment', () => {
    const turnKey = orpc.turns.list.key({
      type: 'infinite',
      input: { projectId: PROJECT, limit: 20 },
    });
    const slice = (id: string, comment: string | null = null) => ({
      id,
      status: 'active',
      comment,
      width: 10,
      height: 10,
    });
    const note = (id: string, ...frames: ReturnType<typeof slice>[]) => ({
      id,
      author: 'agent:claude',
      createdAt: '2026-10-17T10:00:00.000Z',
      message: id,
      frames,
    });
    /** The comment of frame `frm_a` in the standalone note, the group and the note under the group. */
    const comments = (): (string | null | undefined)[] => {
      const [alone, group] = queryClient.getQueryData<FeedView>(turnKey)?.pages[0]?.items ?? [];
      const first = (frames: { comment: string | null }[] | undefined) => frames?.[0]?.comment;
      return [first(alone?.note?.frames), first(group?.frames), first(group?.notes?.[0]?.frames)];
    };
    beforeEach(() => {
      queryClient.setQueryData(turnKey, {
        pages: [
          {
            items: [
              { kind: 'note', note: note('trn_alone', slice('frm_a')) },
              {
                turn: {},
                jobs: [],
                frames: [slice('frm_a', 'old')],
                notes: [note('trn_under', slice('frm_a', 'old'))],
              },
            ],
            nextCursor: null,
          },
        ],
        pageParams: [undefined],
      });
    });

    it('goes into the groups, the notes under them and the standalone notes', () => {
      const base = fakeFrame({ projectId: PROJECT });
      applyFrameChanges(queryClient, orpc, [{ ...base, id: 'frm_a', comment: 'new' }]);
      expect(comments()).toEqual(['new', 'new', 'new']);
    });

    it('goes away with its deletion, and a frame without the key reads as none', () => {
      const base = fakeFrame({ projectId: PROJECT });
      applyFrameChanges(queryClient, orpc, [{ ...base, id: 'frm_a', comment: null }]);
      expect(comments()).toEqual([null, null, null]);
      applyFrameChanges(queryClient, orpc, [{ ...base, id: 'frm_a', comment: 'again' }]);
      // a frame that carries no comment key at all (the studio always sets it, hand-built ones may not)
      applyFrameChanges(queryClient, orpc, [{ ...base, id: 'frm_a' }]);
      expect(comments()).toEqual([null, null, null]);
    });
  });

  it('keeps a trashed frame in the notes that name it, marked, and takes it out of the group', () => {
    const turnKey = orpc.turns.list.key({
      type: 'infinite',
      input: { projectId: PROJECT, limit: 20 },
    });
    const slice = {
      id: 'frm_a',
      status: 'active',
      comment: null,
      width: 10,
      height: 10,
    };
    queryClient.setQueryData(turnKey, {
      pages: [
        {
          items: [
            {
              turn: {},
              jobs: [],
              frames: [slice],
              notes: [
                {
                  id: 'trn_n',
                  author: 'agent:claude',
                  createdAt: '2026-10-17T10:00:00.000Z',
                  message: 'm',
                  frames: [slice],
                },
              ],
            },
          ],
          nextCursor: null,
        },
      ],
      pageParams: [undefined],
    });

    applyFrameChanges(queryClient, orpc, [
      { ...fakeFrame({ projectId: PROJECT }), id: 'frm_a', status: 'trashed' },
    ]);

    const item = queryClient.getQueryData<{
      pages: { items: { frames: unknown[]; notes: { frames: { status: string }[] }[] }[] }[];
    }>(turnKey)?.pages[0]?.items[0];
    expect(item?.frames).toEqual([]);
    expect(item?.notes[0]?.frames[0]?.status).toBe('trashed');
  });

  it('keeps an author-filtered list to the frames of that author', () => {
    const lead = fakeFrame({ projectId: PROJECT });
    const claude = fakeFrame({ projectId: PROJECT, author: 'agent:claude' });
    seed({ projectId: PROJECT, author: 'agent' }, [claude]);
    seed({ projectId: PROJECT, author: 'user' }, [lead]);
    prependFrame(queryClient, orpc, fakeFrame({ projectId: PROJECT, author: 'agent:claude' }));
    prependFrame(queryClient, orpc, fakeFrame({ projectId: PROJECT }));
    expect(idsOf({ projectId: PROJECT, author: 'agent' })[0]).toHaveLength(2);
    expect(idsOf({ projectId: PROJECT, author: 'user' })[0]).toHaveLength(2);
    expect(idsOf({ projectId: PROJECT, author: 'agent' })[0]).not.toContain(lead.id);
  });
});

describe('the trash list', () => {
  it('holds the trashed frames: a restored one leaves it, a purged one too, and a newly made one never joins', () => {
    const kept = fakeFrame({ projectId: PROJECT, status: 'trashed' });
    const restored = fakeFrame({ projectId: OTHER, status: 'trashed' });
    const purged = fakeFrame({ projectId: PROJECT, status: 'trashed' });
    seed({ trashed: true }, [kept, restored, purged]);

    applyFrameChanges(queryClient, orpc, [
      { ...restored, status: 'active' },
      { ...purged, status: 'purged' },
    ]);
    prependFrame(queryClient, orpc, fakeFrame({ projectId: PROJECT }));

    expect(idsOf({ trashed: true })).toEqual([[kept.id]]);
  });

  it('keeps a frame in place when its comment changes while it is trashed', () => {
    const frame = fakeFrame({ projectId: PROJECT, status: 'trashed' });
    seed({ trashed: true }, [frame]);

    applyFrameChanges(queryClient, orpc, [{ ...frame, comment: 'x' }]);

    expect(idsOf({ trashed: true })).toEqual([[frame.id]]);
  });

  it('never puts a trashed frame into a project list, and a purged frame is in no list', () => {
    const frame = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT }, [frame]);

    applyFrameChanges(queryClient, orpc, [{ ...frame, status: 'purged' }]);

    expect(idsOf({ projectId: PROJECT })).toEqual([[]]);
  });
});

describe('a collection’s list', () => {
  const COLLECTION = fakeId('col', 1) as CollectionId;

  it('never takes a new frame in by itself (membership is the studio’s to say), and lets a trashed member go', () => {
    const member = fakeFrame({ projectId: PROJECT });
    seed({ collection: COLLECTION }, [member]);
    const made = fakeFrame({ projectId: PROJECT });

    prependFrame(queryClient, orpc, made);
    applyFrameChanges(queryClient, orpc, [made]);
    expect(idsOf({ collection: COLLECTION })).toEqual([[member.id]]);

    applyFrameChanges(queryClient, orpc, [{ ...member, status: 'trashed' }]);
    expect(idsOf({ collection: COLLECTION })).toEqual([[]]);
  });
});

describe('a search’s list', () => {
  it('never puts a new frame in itself, which would be a second copy of the match rule, and asks the studio again', () => {
    const found = fakeFrame({ projectId: PROJECT });
    seed({ projectId: PROJECT, query: 'cat' }, [found]);
    seed({ projectId: PROJECT }, [found]);
    const made = fakeFrame({ projectId: PROJECT });

    prependFrame(queryClient, orpc, made);

    expect(idsOf({ projectId: PROJECT, query: 'cat' })).toEqual([[found.id]]);
    expect(idsOf({ projectId: PROJECT })).toEqual([[made.id, found.id]]);
    expect(
      queryClient.getQueryState(listKey({ projectId: PROJECT, query: 'cat' }))?.isInvalidated,
    ).toBe(true);
    expect(queryClient.getQueryState(listKey({ projectId: PROJECT }))?.isInvalidated).toBe(false);
  });
});
