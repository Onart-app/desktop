import { describe, expect, it } from 'vitest';

import {
  A,
  B,
  MAIN_A,
  T1,
  T2,
  T3,
  REQUEST,
  SESSION,
  setupMove,
  frameOf,
  textOf,
  twinsIn,
  mainOf,
} from '../../testing/move-world.ts';
import { idOf } from '../../testing/frame-actions-world.ts';

describe('moveFrames: frames into another project', () => {
  it('moves the files, rewrites the sidecar, relocates the row and keeps id, vote and comment', async () => {
    const w = setupMove([frameOf(1, T1, { vote: 'like', comment: 'keep' }), frameOf(2, T1)]);
    const { items } = await w.moveFrames({ ids: [idOf(1), idOf(2)], projectId: B.id });

    const thread = mainOf(w, B);
    expect(thread).toBeDefined();
    expect(items.map((item) => [item.id, item.projectId, item.status])).toEqual([
      [idOf(1), B.id, 'active'],
      [idOf(2), B.id, 'active'],
    ]);
    const first = w.repo.findById(idOf(1));
    expect(first).toMatchObject({
      projectId: B.id,
      threadId: thread?.id,
      vote: 'like',
      comment: 'keep',
      key: '1'.repeat(64),
      files: { image: { win: 'E:\\bravo\\pic1.png' }, sidecar: { win: 'E:\\bravo\\pic1.json' } },
    });
    expect(w.memory.disk.has('E:\\bravo\\pic1.png')).toBe(true);
    expect(w.memory.disk.has('E:\\alpha\\pic1.png')).toBe(false);
    expect(w.memory.disk.has('E:\\alpha\\pic1.json')).toBe(false);
    expect(textOf(w, 'E:\\bravo\\pic1.json')).toMatchObject({
      sidecarVersion: 1,
      id: idOf(1),
      projectId: B.id,
      threadId: thread?.id,
      turnId: first?.turnId,
      files: { image: { win: 'E:\\bravo\\pic1.png' }, sidecar: { win: 'E:\\bravo\\pic1.json' } },
    });
    expect(textOf(w, 'E:\\bravo\\pic1.json')).not.toHaveProperty('status');
    expect(textOf(w, 'E:\\bravo\\pic1.json')).not.toHaveProperty('old');
  });

  it('makes one twin turn per source turn: same request and time, no jobs, project and thread of the target', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1), frameOf(3, T2), frameOf(4, T3)]);
    await w.moveFrames({ ids: [idOf(1), idOf(2), idOf(3), idOf(4)], projectId: B.id });

    const thread = mainOf(w, B);
    const [first, second, third] = twinsIn(w, B);
    expect([first?.kind, second?.kind, third?.kind]).toEqual(['generate', 'generate', 'import']);
    expect(first).toMatchObject({
      author: 'user',
      createdAt: T1.createdAt,
      projectId: B.id,
      threadId: thread?.id,
      jobIds: [],
      request: { ...REQUEST, projectId: B.id, threadId: thread?.id },
    });
    expect(second).toMatchObject({ createdAt: T2.createdAt, request: { prompt: REQUEST.prompt } });
    expect(third).toMatchObject({ createdAt: T3.createdAt });
    // the request still names the same input frames: only its place changed
    expect(first).toMatchObject({ request: { refs: ['frm_0000000099'] } });
    const turnOf = (n: number) => w.repo.findById(idOf(n))?.turnId;
    expect([turnOf(1), turnOf(2), turnOf(3), turnOf(4)]).toEqual([
      first?.id,
      first?.id,
      second?.id,
      third?.id,
    ]);
  });

  it('publishes thread.created, turn.created per new twin and one frame.updated, and journals nothing', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1), frameOf(3, T2)]);
    await w.moveFrames({ ids: [idOf(1), idOf(2), idOf(3)], projectId: B.id });

    expect(w.bus.events.map((event) => event.type)).toEqual([
      'thread.created',
      'turn.created',
      'turn.created',
      'frame.updated',
    ]);
    expect(w.bus.events.at(-1)?.data).toEqual({ ids: [idOf(1), idOf(2), idOf(3)] });
    expect(w.journal.entries).toEqual([]);
  });

  it('gives a clash a free name (_v2) and an old thread-folder frame lands flat in the target root', async () => {
    const taken = frameOf(5, T1, { projectId: B.id });
    const w = setupMove([frameOf(1, T1), frameOf(2, T1, {}, 'lighthouse'), taken]);
    // the row of B already uses the name pic1, and a stray file uses pic2
    w.repo.update({
      ...taken,
      files: {
        image: { win: 'E:\\bravo\\pic1.png', wsl: '/mnt/e/bravo/pic1.png' },
        sidecar: { win: 'E:\\bravo\\pic1.json', wsl: '/mnt/e/bravo/pic1.json' },
      },
    });
    w.memory.disk.set('E:\\bravo\\pic2.json', { text: '{}' });

    await w.moveFrames({ ids: [idOf(1), idOf(2)], projectId: B.id });

    expect(w.repo.findById(idOf(1))?.files.image.win).toBe('E:\\bravo\\pic1_v2.png');
    expect(w.repo.findById(idOf(2))?.files.image.win).toBe('E:\\bravo\\pic2_v2.png');
    expect(w.memory.disk.has('E:\\alpha\\lighthouse\\pic2.png')).toBe(false);
    expect(textOf(w, 'E:\\bravo\\pic1_v2.json')).toMatchObject({
      files: { sidecar: { win: 'E:\\bravo\\pic1_v2.json' } },
    });
  });

  it('skips a frame already in the target and writes a sidecar even when the old one was missing', async () => {
    const there = frameOf(1, T1, { projectId: B.id });
    const w = setupMove([there, frameOf(2, T1)]);
    w.memory.disk.delete('E:\\alpha\\pic2.json');

    const { items } = await w.moveFrames({ ids: [idOf(1), idOf(2)], projectId: B.id });

    expect(items.map((item) => item.projectId)).toEqual([B.id, B.id]);
    expect(w.bus.events.at(-1)?.data).toEqual({ ids: [idOf(2)] });
    expect(textOf(w, 'E:\\bravo\\pic2.json')).toMatchObject({ id: idOf(2), projectId: B.id });
  });

  it('refuses an unknown frame or project, a trashed or purged frame and a frame a job reads, changing nothing', async () => {
    const w = setupMove(
      [
        frameOf(1, T1),
        frameOf(2, T1, { status: 'trashed' }),
        frameOf(3, T1, { status: 'purged' }),
        frameOf(4, T1),
      ],
      { inUse: [idOf(4)] },
    );

    await expect(w.moveFrames({ ids: [idOf(1), idOf(9)], projectId: B.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      w.moveFrames({ ids: [idOf(1)], projectId: 'prj_zzzzzzzzzz' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    for (const bad of [2, 3]) {
      await expect(
        w.moveFrames({ ids: [idOf(1), idOf(bad)], projectId: B.id }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
    await expect(w.moveFrames({ ids: [idOf(1), idOf(4)], projectId: B.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'in-use', ids: [idOf(4)] },
    });
    expect(w.repo.findById(idOf(1))?.projectId).toBe(A.id);
    expect(w.memory.disk.has('E:\\alpha\\pic1.png')).toBe(true);
    expect(w.bus.events).toEqual([]);
    expect(twinsIn(w, B)).toEqual([]);
  });

  it('refuses to trash a frame a job reads with the same in-use conflict, moving nothing, and trashes it when free', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1), frameOf(3, T1, { status: 'trashed' })], {
      inUse: [idOf(2), idOf(3)],
    });

    await expect(w.trashFrames({ ids: [idOf(1), idOf(2)] })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'in-use', ids: [idOf(2)] },
    });
    expect(w.repo.findById(idOf(1))).toMatchObject({ status: 'active' });
    expect(w.memory.disk.has('E:\\alpha\\pic1.png')).toBe(true);
    expect(w.bus.events).toEqual([]);

    // a frame already in the trash is left alone, so a job reading it blocks nothing
    await expect(w.trashFrames({ ids: [idOf(3)] })).resolves.toMatchObject({
      items: [{ id: idOf(3), status: 'trashed' }],
    });
    const free = await w.trashFrames({ ids: [idOf(1)] });
    expect(free.items[0]?.status).toBe('trashed');
  });

  it('brings frames back under their old head on an undo, and reuses the twin on a repeated move', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
    await w.moveFrames({ ids: [idOf(1)], projectId: B.id });
    const twin = twinsIn(w, B)[0];
    const turnsOfA = twinsIn(w, A).length;

    // undo: the frame returns to A's main thread under the ORIGINAL turn, no second head
    await w.moveFrames({ ids: [idOf(1)], projectId: A.id });
    expect(w.repo.findById(idOf(1))).toMatchObject({
      projectId: A.id,
      turnId: T1.id,
      threadId: MAIN_A.id,
    });
    expect(twinsIn(w, A)).toHaveLength(turnsOfA);

    // again: the earlier twin of B serves, no third turn
    await w.moveFrames({ ids: [idOf(1), idOf(2)], projectId: B.id });
    expect(twinsIn(w, B)).toEqual([twin]);
    expect(w.repo.findById(idOf(2))?.turnId).toBe(twin?.id);
    expect(w.bus.events.filter((event) => event.type === 'turn.created')).toHaveLength(1);
  });
});

describe('the anonymous session: nothing enters it from another project', () => {
  it('refuses a move and a restore of another project’s frame into «Сеанс», changing nothing', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1, { status: 'trashed' })]);

    await expect(w.moveFrames({ ids: [idOf(1)], projectId: SESSION.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'anonymous' },
    });
    await expect(w.restoreFrames({ ids: [idOf(2)], projectId: SESSION.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'anonymous' },
    });
    expect(w.repo.findById(idOf(1))).toMatchObject({ projectId: A.id, status: 'active' });
    expect(w.repo.findById(idOf(2))).toMatchObject({ projectId: A.id, status: 'trashed' });
    expect(w.bus.events).toEqual([]);
  });
});
