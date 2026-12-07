import { describe, expect, it } from 'vitest';

import { frame, idOf, INFO, OTHER, PROJECT, setup } from '../../testing/frame-actions-world.ts';

describe('voteFrames', () => {
  it('likes, dislikes and clears, journaling each change with the author and the time', async () => {
    const s = setup([frame(1), frame(2)]);
    const liked = await s.voteFrames({
      ids: [idOf(1), idOf(2)],
      vote: 'like',
      author: 'agent:fern',
    });
    expect(liked.items.map((item) => item.vote)).toEqual(['like', 'like']);
    await s.voteFrames({ ids: [idOf(1)], vote: 'dislike' });
    expect(s.repo.findById(idOf(1))?.vote).toBe('dislike');
    await s.voteFrames({ ids: [idOf(1)], vote: null });
    expect(s.repo.findById(idOf(1))?.vote).toBeUndefined();
    expect(s.journal.entries).toEqual([
      expect.objectContaining({ seq: 1, frameId: idOf(1), action: 'like', author: 'agent:fern' }),
      expect.objectContaining({ seq: 2, frameId: idOf(2), action: 'like', author: 'agent:fern' }),
      expect.objectContaining({ seq: 3, frameId: idOf(1), action: 'dislike', author: 'user' }),
      expect.objectContaining({
        seq: 4,
        frameId: idOf(1),
        action: 'clear',
        author: 'user',
        threadId: 'thr_aaaaaaaaaa',
        at: '2026-10-17T09:00:00.000Z',
      }),
    ]);
  });

  it('leaves a frame already in the wanted state alone: no journal line, no event', async () => {
    const s = setup([frame(1, { vote: 'like' }), frame(2)]);
    await s.voteFrames({ ids: [idOf(1)], vote: 'like' });
    await s.voteFrames({ ids: [idOf(2)], vote: null });
    expect(s.journal.entries).toEqual([]);
    expect(s.bus.events).toEqual([]);
  });

  it('publishes a pick.changed for each journal entry, then one frame.updated with the frames that changed', async () => {
    const s = setup([frame(1, { vote: 'like' }), frame(2), frame(3)]);
    await s.voteFrames({ ids: [idOf(1), idOf(2), idOf(3), idOf(2)], vote: 'like' });
    expect(s.bus.events.map((event) => [event.type, event.data])).toEqual([
      [
        'pick.changed',
        {
          seq: 1,
          frameId: idOf(2),
          threadId: 'thr_aaaaaaaaaa',
          action: 'like',
          author: 'user',
          at: '2026-10-17T09:00:00.000Z',
        },
      ],
      [
        'pick.changed',
        {
          seq: 2,
          frameId: idOf(3),
          threadId: 'thr_aaaaaaaaaa',
          action: 'like',
          author: 'user',
          at: '2026-10-17T09:00:00.000Z',
        },
      ],
      [
        'frame.updated',
        {
          ids: [idOf(2), idOf(3)],
          frames: [frame(2, { vote: 'like' }), frame(3, { vote: 'like' })],
        },
      ],
    ]);
  });

  it('fails with NOT_FOUND before changing anything when one id is unknown', async () => {
    const s = setup([frame(1)]);
    await expect(s.voteFrames({ ids: [idOf(1), idOf(9)], vote: 'like' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(s.repo.findById(idOf(1))?.vote).toBeUndefined();
    expect(s.journal.entries).toEqual([]);
  });
});

describe('trashFrames and restoreFrames', () => {
  const TRASH = 'E:\\gallery\\_trash';
  const sidecarOf = (s: ReturnType<typeof setup>, path: string): Record<string, unknown> =>
    JSON.parse(s.files.disk.get(path)?.text ?? '{}') as Record<string, unknown>;

  it('moves the pair flat into the gallery’s trash with trashedFrom, and back to its place, deleting nothing', async () => {
    const s = setup([frame(1)]);
    const image = 'E:\\out\\t\\t_m_s1.png';
    const sidecar = 'E:\\out\\t\\t_m_s1.json';

    const trashed = await s.trashFrames({ ids: [idOf(1)] });
    expect(trashed.items[0]).toMatchObject({
      status: 'trashed',
      trashedFrom: { path: 't\\t_m_s1.png' },
      files: {
        image: { win: `${TRASH}\\t_m_s1.png`, wsl: '/mnt/e/gallery/_trash/t_m_s1.png' },
        sidecar: { win: `${TRASH}\\t_m_s1.json` },
      },
    });
    expect([...s.files.disk.keys()].sort()).toEqual([
      `${TRASH}\\t_m_s1.json`,
      `${TRASH}\\t_m_s1.png`,
    ]);
    expect(sidecarOf(s, `${TRASH}\\t_m_s1.json`)).toMatchObject({
      trashedFrom: { path: 't\\t_m_s1.png' },
      files: { image: { win: `${TRASH}\\t_m_s1.png` } },
    });

    const restored = await s.restoreFrames({ ids: [idOf(1)] });
    expect(restored.items[0]).toMatchObject({
      status: 'active',
      files: { image: { win: image }, sidecar: { win: sidecar } },
    });
    expect(restored.items[0]?.trashedFrom).toBeUndefined();
    expect([...s.files.disk.keys()].sort()).toEqual([sidecar, image]);
    expect(s.files.disk.get(image)?.info).toEqual(INFO);
    expect(sidecarOf(s, sidecar)).not.toHaveProperty('trashedFrom');
  });

  it('adopts the pair a crashed trash left in the trash instead of writing the frame again as _v2', async () => {
    const s = setup([frame(1)]);
    // the first attempt moved the files, then the studio died before the row followed: the row is still active
    s.files.disk.delete('E:\\out\\t\\t_m_s1.png');
    s.files.disk.delete('E:\\out\\t\\t_m_s1.json');
    s.files.addImage(`${TRASH}\\t_m_s1.png`, INFO);
    s.files.disk.set(`${TRASH}\\t_m_s1.json`, { text: `{"id":"${idOf(1)}"}` });

    const trashed = await s.trashFrames({ ids: [idOf(1)] });

    expect(trashed.items[0]).toMatchObject({
      status: 'trashed',
      files: { image: { win: `${TRASH}\\t_m_s1.png` }, sidecar: { win: `${TRASH}\\t_m_s1.json` } },
    });
    expect([...s.files.disk.keys()].sort()).toEqual([
      `${TRASH}\\t_m_s1.json`,
      `${TRASH}\\t_m_s1.png`,
    ]);
    expect(sidecarOf(s, `${TRASH}\\t_m_s1.json`)).toMatchObject({
      trashedFrom: { path: 't\\t_m_s1.png' },
    });
  });

  it('gives a name clash in the trash a free name for the PNG and its sidecar together', async () => {
    const s = setup([frame(1), frame(2, { projectId: OTHER.id })]);
    s.files.disk.set(`${TRASH}\\t_m_s1.json`, { text: 'the user put this here' });
    s.repo.update({
      ...frame(2, { projectId: OTHER.id }),
      files: {
        image: { win: 'E:\\other\\t\\t_m_s1.png', wsl: '/mnt/e/other/t/t_m_s1.png' },
        sidecar: { win: 'E:\\other\\t\\t_m_s1.json', wsl: '/mnt/e/other/t/t_m_s1.json' },
      },
    });
    s.files.disk.set('E:\\other\\t\\t_m_s1.png', { info: INFO });

    const trashed = await s.trashFrames({ ids: [idOf(1), idOf(2)] });

    expect(trashed.items.map((item) => item.files.image.win)).toEqual([
      `${TRASH}\\t_m_s1_v2.png`,
      `${TRASH}\\t_m_s1_v3.png`,
    ]);
    expect(trashed.items.map((item) => item.files.sidecar.win)).toEqual([
      `${TRASH}\\t_m_s1_v2.json`,
      `${TRASH}\\t_m_s1_v3.json`,
    ]);
    expect(s.files.disk.get(`${TRASH}\\t_m_s1.json`)?.text).toBe('the user put this here');
  });

  it('restores to a taken place flat in the root under a free name', async () => {
    const s = setup([frame(1)]);
    await s.trashFrames({ ids: [idOf(1)] });
    s.files.disk.set('E:\\out\\t\\t_m_s1.png', { info: { ...INFO, width: 1 } });

    const restored = await s.restoreFrames({ ids: [idOf(1)] });

    expect(restored.items[0]?.files.image.win).toBe('E:\\out\\t_m_s1.png');
    expect(s.files.disk.get('E:\\out\\t\\t_m_s1.png')?.info?.width).toBe(1);
    expect(s.files.disk.has('E:\\out\\t_m_s1.json')).toBe(true);
    expect(s.repo.findById(idOf(1))?.status).toBe('active');
  });

  it('keeps the vote through the trash and journals trash and restore with the author', async () => {
    const s = setup([frame(1, { vote: 'dislike' })]);
    await s.trashFrames({ ids: [idOf(1)], author: 'agent:fern' });
    await s.restoreFrames({ ids: [idOf(1)] });
    expect(s.repo.findById(idOf(1))?.vote).toBe('dislike');
    expect(s.journal.entries.map((entry) => [entry.action, entry.author])).toEqual([
      ['trash', 'agent:fern'],
      ['restore', 'user'],
    ]);
  });

  it('hides trashed frames from the list unless asked, and restore brings them back', async () => {
    const s = setup([frame(1), frame(2)]);
    await s.trashFrames({ ids: [idOf(1)] });
    const ids = async (input: Parameters<typeof s.list>[0]) =>
      (await s.list(input)).items.map((item) => item.id);
    expect(await ids({})).toEqual([idOf(2)]);
    expect(await ids({ trashed: true })).toEqual([idOf(1)]);
    expect(await ids({ trashed: false })).toEqual([idOf(2)]);
    expect(await ids({ status: 'trashed' })).toEqual([idOf(1)]);
    await s.restoreFrames({ ids: [idOf(1)] });
    expect(await ids({})).toEqual([idOf(2), idOf(1)]);
    expect(await ids({ trashed: true })).toEqual([]);
  });

  it('does nothing for a frame already trashed or already active', async () => {
    const s = setup([frame(1)]);
    await s.restoreFrames({ ids: [idOf(1)] });
    await s.trashFrames({ ids: [idOf(1)] });
    await s.trashFrames({ ids: [idOf(1)] });
    expect(s.journal.entries.map((entry) => entry.action)).toEqual(['trash']);
    expect(s.bus.events.map((event) => event.type)).toEqual(['pick.changed', 'frame.updated']);
  });

  it('trashes a frame whose sidecar is missing, and one whose PNG is gone in its row alone', async () => {
    const s = setup([frame(1), frame(2)]);
    s.files.disk.delete('E:\\out\\t\\t_m_s1.json');
    await s.trashFrames({ ids: [idOf(1)] });
    expect(s.repo.findById(idOf(1))?.status).toBe('trashed');
    s.files.disk.delete('E:\\out\\t\\t_m_s2.png');

    await s.trashFrames({ ids: [idOf(2)] });

    expect(s.repo.findById(idOf(2))).toMatchObject({
      status: 'trashed',
      trashedFrom: { path: 't\\t_m_s2.png' },
      files: { image: { win: `${TRASH}\\t_m_s2.png` }, sidecar: { win: `${TRASH}\\t_m_s2.json` } },
    });
    expect(s.files.disk.has(`${TRASH}\\t_m_s2.png`)).toBe(false);
    expect([...s.files.disk.keys()].filter((path) => path.includes('s2'))).toEqual([
      `${TRASH}\\t_m_s2.json`,
    ]);
  });

  it('still refuses a frame whose PNG or sidecar is there outside its project’s root, moving nothing', async () => {
    const s = setup([
      frame(1, {
        files: {
          image: { win: 'E:\\elsewhere\\a.png', wsl: '/x' },
          sidecar: { win: 'E:\\elsewhere\\a.json', wsl: '/x' },
        },
      }),
    ]);
    const before = [...s.files.disk.keys()].sort();

    await expect(s.trashFrames({ ids: [idOf(1)] })).rejects.toMatchObject({ code: 'INTERNAL' });
    s.files.disk.delete('E:\\elsewhere\\a.png');
    await expect(s.trashFrames({ ids: [idOf(1)] })).rejects.toMatchObject({ code: 'INTERNAL' });

    expect([...s.files.disk.keys()].sort()).toEqual(
      before.filter((path) => path !== 'E:\\elsewhere\\a.png'),
    );
    expect(s.repo.findById(idOf(1))?.status).toBe('active');
  });

  it('keeps the frames done before a failure and still announces them', async () => {
    const s = setup([frame(1), frame(2)]);
    const moveIn = s.files.moveIn.bind(s.files);
    s.files.moveIn = (from, to) =>
      from.endsWith('s2.png') ? Promise.reject(new Error('locked')) : moveIn(from, to);
    await expect(s.trashFrames({ ids: [idOf(1), idOf(2)] })).rejects.toThrow('locked');
    expect(s.repo.findById(idOf(1))?.status).toBe('trashed');
    expect(s.bus.events.map((event) => event.type)).toEqual(['pick.changed', 'frame.updated']);
    expect(s.bus.events.at(-1)?.data).toEqual({ ids: [idOf(1)] });
  });

  it('answers NOT_FOUND for an unknown id before moving anything', async () => {
    const s = setup([frame(1)]);
    await expect(s.trashFrames({ ids: [idOf(1), idOf(9)] })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(s.files.disk.has('E:\\out\\t\\t_m_s1.png')).toBe(true);
  });
});

describe('frames.list filters', () => {
  it('filters by vote, and a missing projectId lists every project', async () => {
    const s = setup([
      frame(1, { vote: 'like' }),
      frame(2),
      frame(3, { projectId: OTHER.id, vote: 'like' }),
      frame(4, { vote: 'dislike' }),
    ]);
    const ids = async (input: Parameters<typeof s.list>[0]) =>
      (await s.list(input)).items.map((item) => item.id);
    expect(await ids({ vote: 'like' })).toEqual([idOf(3), idOf(1)]);
    expect(await ids({ vote: 'like', projectId: PROJECT.id })).toEqual([idOf(1)]);
    expect(await ids({ vote: 'dislike' })).toEqual([idOf(4)]);
    expect(await ids({ vote: 'not-dislike' })).toEqual([idOf(3), idOf(2), idOf(1)]);
    expect(await ids({})).toEqual([idOf(4), idOf(3), idOf(2), idOf(1)]);
  });

  it('serialises concurrent calls on one frame: the second finds it already trashed', async () => {
    const s = setup([frame(1)]);
    const results = await Promise.allSettled([
      s.trashFrames({ ids: [idOf(1)] }),
      s.trashFrames({ ids: [idOf(1)] }),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(s.journal.entries).toHaveLength(1);
  });
});

describe('commentFrame', () => {
  it('sets a trimmed comment, journals it with the text and publishes pick.changed then frame.updated', async () => {
    const s = setup([frame(1)]);
    const saved = await s.commentFrame({
      id: idOf(1),
      comment: '  warmer light \n',
      author: 'user',
    });
    expect(saved.comment).toBe('warmer light');
    expect(s.repo.findById(idOf(1))?.comment).toBe('warmer light');
    expect(s.journal.entries).toEqual([
      {
        seq: 1,
        frameId: idOf(1),
        threadId: 'thr_aaaaaaaaaa',
        action: 'comment',
        author: 'user',
        at: '2026-10-17T09:00:00.000Z',
        comment: 'warmer light',
      },
    ]);
    expect(s.bus.events.map((event) => event.type)).toEqual(['pick.changed', 'frame.updated']);
    expect(s.bus.events[0]?.data).toMatchObject({ action: 'comment', comment: 'warmer light' });
    expect(s.bus.events[1]?.data).toMatchObject({
      ids: [idOf(1)],
      frames: [{ comment: 'warmer light' }],
    });
  });

  it('defaults the author to the user and keeps an agent as given', async () => {
    const s = setup([frame(1)]);
    await s.commentFrame({ id: idOf(1), comment: 'a' });
    await s.commentFrame({ id: idOf(1), comment: 'b', author: 'agent:claude' });
    expect(s.journal.entries.map((entry) => entry.author)).toEqual(['user', 'agent:claude']);
  });

  it('changes nothing for the same text, also with other spaces around it', async () => {
    const s = setup([frame(1, { comment: 'warmer' })]);
    await s.commentFrame({ id: idOf(1), comment: 'warmer' });
    await s.commentFrame({ id: idOf(1), comment: '  warmer ' });
    expect(s.journal.entries).toEqual([]);
    expect(s.bus.events).toEqual([]);
  });

  it('deletes the comment with null or an empty text, journaling null; deleting none changes nothing', async () => {
    const s = setup([frame(1, { comment: 'warmer' }), frame(2)]);
    expect((await s.commentFrame({ id: idOf(1), comment: null })).comment).toBeNull();
    expect(s.journal.entries[0]).toMatchObject({ action: 'comment', comment: null });
    await s.commentFrame({ id: idOf(2), comment: '' });
    await s.commentFrame({ id: idOf(2), comment: '   ' });
    expect(s.repo.findById(idOf(2))?.comment ?? null).toBeNull();
    expect(s.journal.entries).toHaveLength(1);
  });

  it('answers NOT_FOUND for an unknown frame and INVALID_INPUT over 1000 characters', async () => {
    const s = setup([frame(1)]);
    await expect(s.commentFrame({ id: idOf(9), comment: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(s.commentFrame({ id: idOf(1), comment: 'a'.repeat(1001) })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(
      s.commentFrame({ id: idOf(1), comment: `  ${'a'.repeat(1000)} ` }),
    ).resolves.toBeDefined();
    expect(s.journal.entries).toHaveLength(1);
  });

  it('keeps the vote and the place of the frame, also a trashed one', async () => {
    const s = setup([frame(1, { vote: 'like' })]);
    await s.trashFrames({ ids: [idOf(1)] });
    const saved = await s.commentFrame({ id: idOf(1), comment: 'back later' });
    expect(saved).toMatchObject({ status: 'trashed', vote: 'like', comment: 'back later' });
    expect(saved.files.image.win).toBe('E:\\gallery\\_trash\\t_m_s1.png');
  });
});
