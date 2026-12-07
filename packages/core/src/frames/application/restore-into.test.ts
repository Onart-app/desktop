import { describe, expect, it } from 'vitest';

import { A, B, T1, setupMove, frameOf, textOf, mainOf } from '../../testing/move-world.ts';
import { idOf, INFO } from '../../testing/frame-actions-world.ts';

import type { FrameId } from '@onart/contracts';
import type { MoveWorld } from '../../testing/move-world.ts';

describe('restoreFrames { projectId }: from the trash straight into another project', () => {
  const trashed = async (w: MoveWorld, ...ids: FrameId[]): Promise<void> => {
    await w.trashFrames({ ids });
    w.bus.events.length = 0;
  };

  it('lands the frame active in the target, no matter that its old place is taken, and journals a restore with the new thread', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
    await trashed(w, idOf(1));
    w.memory.disk.set('E:\\alpha\\pic1.png', { text: 'someone else took the old place' });

    const { items } = await w.restoreFrames({
      ids: [idOf(1)],
      projectId: B.id,
      author: 'agent:fern',
    });

    const thread = mainOf(w, B);
    expect(items[0]).toMatchObject({
      status: 'active',
      projectId: B.id,
      threadId: thread?.id,
      files: { image: { win: 'E:\\bravo\\pic1.png' } },
    });
    expect(w.memory.disk.has('E:\\alpha\\_trash\\pic1.png')).toBe(false);
    expect(w.memory.disk.get('E:\\alpha\\pic1.png')?.text).toBe('someone else took the old place');
    expect(textOf(w, 'E:\\bravo\\pic1.json')).toMatchObject({
      projectId: B.id,
      threadId: thread?.id,
    });
    expect(w.journal.entries.at(-1)).toMatchObject({
      frameId: idOf(1),
      action: 'restore',
      author: 'agent:fern',
      threadId: thread?.id,
    });
    expect(w.bus.events.map((event) => event.type)).toEqual([
      'thread.created',
      'turn.created',
      'pick.changed',
      'frame.updated',
    ]);
  });

  it('restores a frame of the target’s own project in place (today’s path), leaves active ones alone and mixes both', async () => {
    const own = frameOf(3, T1, { projectId: B.id });
    const w = setupMove([frameOf(1, T1), frameOf(2, T1), own]);
    w.repo.update({
      ...own,
      files: {
        image: { win: 'E:\\bravo\\own.png', wsl: '/mnt/e/bravo/own.png' },
        sidecar: { win: 'E:\\bravo\\own.json', wsl: '/mnt/e/bravo/own.json' },
      },
      status: 'active',
    });
    w.memory.addImage('E:\\bravo\\own.png', INFO);
    w.memory.disk.set('E:\\bravo\\own.json', { text: '{}' });
    await trashed(w, idOf(1), idOf(3));

    const { items } = await w.restoreFrames({ ids: [idOf(1), idOf(2), idOf(3)], projectId: B.id });

    expect(items.map((item) => [item.id, item.projectId, item.status])).toEqual([
      [idOf(1), B.id, 'active'],
      [idOf(2), A.id, 'active'],
      [idOf(3), B.id, 'active'],
    ]);
    expect(items[2]?.files.image.win).toBe('E:\\bravo\\own.png');
    expect(w.bus.events.at(-1)?.data).toEqual({ ids: [idOf(1), idOf(3)] });
  });

  it('keeps today’s restore for a call without a project, and refuses an unknown project', async () => {
    const w = setupMove([frameOf(1, T1)]);
    await trashed(w, idOf(1));
    await expect(
      w.restoreFrames({ ids: [idOf(1)], projectId: 'prj_zzzzzzzzzz' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(w.repo.findById(idOf(1))?.status).toBe('trashed');

    const { items } = await w.restoreFrames({ ids: [idOf(1)] });
    expect(items[0]).toMatchObject({ projectId: A.id, status: 'active' });
  });
});
