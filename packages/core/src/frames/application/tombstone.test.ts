import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { idOf } from '../../testing/frame-actions-world.ts';
import { A, B, setupMove, frameOf, T1, twinsIn } from '../../testing/move-world.ts';

import type { FrameId } from '@onart/contracts';
import type { MoveWorld } from '../../testing/move-world.ts';

/** The frames of a deleted project wait in the trash; «Відновити» must name where to. */
describe('the trashed frames of a deleted project (a tombstone)', () => {
  const buried = async (w: MoveWorld, ...ids: FrameId[]): Promise<void> => {
    await w.trashFrames({ ids });
    w.projects.bury(A.id, '2026-10-29T00:00:00.000Z');
    w.bus.events.length = 0;
    w.journal.entries.length = 0;
  };

  it('refuses a restore without a target, moving nothing', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
    await buried(w, idOf(1));
    const before = w.repo.findById(idOf(1));

    await expect(w.restoreFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'source-gone', ids: [idOf(1)] },
    });
    expect(w.repo.findById(idOf(1))).toEqual(before);
    expect(w.memory.disk.has(before?.files.image.win ?? '')).toBe(true);
    expect(w.journal.entries).toEqual([]);
  });

  it('restores into a live project as an import of its own, and the tombstone goes with its last frame', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
    await buried(w, idOf(1), idOf(2));

    const { items } = await w.restoreFrames({ ids: [idOf(1)], projectId: B.id });

    expect(items[0]).toMatchObject({ status: 'active', projectId: B.id });
    expect(items[0]?.trashedFrom).toBeUndefined();
    expect(items[0]?.files.image.win).toBe('E:\\bravo\\pic1.png');
    expect(twinsIn(w, B).map((turn) => turn.kind)).toEqual(['import']);
    expect(w.projects.findTombstone(A.id)).toBeDefined();

    await w.purgeFrames({ ids: [idOf(2)] });

    expect(w.journal.entries.map((entry) => [entry.action, entry.frameId])).toEqual([
      ['restore', idOf(1)],
      ['purge', idOf(2)],
    ]);
    expect(w.projects.findTombstone(A.id)).toBeUndefined();
    expect(w.projects.rows.map((row) => row.id)).not.toContain(A.id);
  });

  it('reaches the tombstone’s frames in a whole-trash purge, proven in the shared trash', async () => {
    const w = setupMove([frameOf(1, T1)]);
    await buried(w, idOf(1));
    const image = w.repo.findById(idOf(1))?.files.image.win ?? '';
    expect(image.startsWith('E:\\gallery\\_trash\\')).toBe(true);

    expect(await w.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID })).toEqual({
      purged: 1,
      ids: [idOf(1)],
    });

    expect(w.memory.disk.has(image)).toBe(false);
    expect(w.projects.findTombstone(A.id)).toBeUndefined();
  });
});
