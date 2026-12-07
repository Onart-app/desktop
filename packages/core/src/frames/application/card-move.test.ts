import { isMainFrame, pathPairFromWindows } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { cardOf, lockMoves, setupCard, stateOf } from '../../testing/card-world.ts';
import { idOf } from '../../testing/frame-actions-world.ts';
import { A, B, frameOf, SESSION, setupMove, T1, textOf } from '../../testing/move-world.ts';
import { markedPicture, sealedFilesOver } from '../../testing/session-world.ts';

import type { Frame } from '@onart/contracts';

/** Moving a card, restoring it into another project, keeping from the session and the session's delete. */

const TRASH = 'E:\\gallery\\_trash';

/** Frame `n` of project B named `pic<name>`: the name a trashed or a deleted row of the card may collide with. */
const inBravo = (n: number, name: number): Frame =>
  frameOf(n, T1, {
    projectId: B.id,
    files: {
      image: pathPairFromWindows(`E:\\bravo\\pic${String(name)}.png`),
      sidecar: pathPairFromWindows(`E:\\bravo\\pic${String(name)}.json`),
    },
  });

describe('frames.move on a card', () => {
  it('takes the whole card: active versions with their files, trashed and deleted rows by their rows alone', async () => {
    const w = setupCard();
    await w.trashFrames({ ids: [idOf(2), idOf(3)] });
    await w.purgeFrames({ ids: [idOf(3)] });

    const { items } = await w.moveFrames({ ids: [idOf(1)], projectId: B.id });

    expect(items.map((item) => item.id)).toEqual([idOf(1)]);
    expect(w.repo.versionsOf(idOf(1)).map((row) => row.projectId)).toEqual([B.id, B.id, B.id]);
    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'trashed/version', 'purged/version']);
    expect(w.memory.disk.has('E:\\bravo\\pic1.png')).toBe(true);
    // the trashed row stays in the trash; its sidecar, which names the project, is rewritten, its origin is flat in the new root
    expect(w.memory.disk.has(`${TRASH}\\pic2.png`)).toBe(true);
    expect(textOf(w, `${TRASH}\\pic2.json`)).toMatchObject({ projectId: B.id });
    expect(w.repo.findById(idOf(2))?.trashedFrom).toEqual({ path: 'pic2.png' });
    expect(w.repo.findById(idOf(2))?.threadId).toBe(w.repo.findById(idOf(1))?.threadId);
    expect(w.bus.events.at(-1)?.data).toEqual({ ids: [idOf(2), idOf(3)] });
  });

  it('takes the whole card when a version is named', async () => {
    const w = setupCard();

    await w.moveFrames({ ids: [idOf(3)], projectId: B.id });

    expect(w.repo.versionsOf(idOf(1)).map((row) => row.projectId)).toEqual([B.id, B.id, B.id]);
  });

  it('gives a trashed and a deleted row a file name the target is free of', async () => {
    const w = setupCard({}, [inBravo(5, 2), inBravo(6, 3)]);
    await w.trashFrames({ ids: [idOf(2), idOf(3)] });
    await w.purgeFrames({ ids: [idOf(3)] });

    await w.moveFrames({ ids: [idOf(1)], projectId: B.id });

    expect(w.repo.findById(idOf(2))?.files.image.win).toBe(`${TRASH}\\pic2_v2.png`);
    expect(w.memory.disk.has(`${TRASH}\\pic2_v2.png`)).toBe(true);
    expect(w.memory.disk.has(`${TRASH}\\pic2.png`)).toBe(false);
    expect(textOf(w, `${TRASH}\\pic2_v2.json`)).toMatchObject({ projectId: B.id });
    expect(w.repo.findById(idOf(3))?.files.image.win).toBe(`${TRASH}\\pic3_v2.png`);
  });

  it('is refused whole when a job reads one version of the card: nothing moves', async () => {
    const w = setupCard({ inUse: [idOf(3)] });

    await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'in-use', ids: [idOf(3)] },
    });

    expect(w.repo.versionsOf(idOf(1)).map((row) => row.projectId)).toEqual([A.id, A.id, A.id]);
  });

  it('leaves the main where it was when it cannot move, and the retry finishes the card', async () => {
    const w = setupCard();
    await w.trashFrames({ ids: [idOf(2)] });
    const undo = lockMoves(w, 'alpha\\pic1.png');

    await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toThrow(
      'the disk refused',
    );

    expect(w.repo.versionsOf(idOf(1)).map((row) => row.projectId)).toEqual([A.id, A.id, B.id]);
    undo();
    await w.moveFrames({ ids: [idOf(1)], projectId: B.id });
    expect(w.repo.versionsOf(idOf(1)).map((row) => row.projectId)).toEqual([B.id, B.id, B.id]);
  });

  it('hands a card a failed move split to its version in the other project when the source project is deleted', async () => {
    const w = setupCard();
    lockMoves(w, 'alpha\\pic1.png');
    await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toThrow(
      'the disk refused',
    );

    await w.purgeProject(A);

    expect(stateOf(w, 1, 2, 3)).toEqual(['purged/version', 'active/version', 'active/main']);
  });
});

describe('frames.restore into another project, for a card', () => {
  it('takes the rows trashed with the main along, the main first, and the other rows by their rows', async () => {
    const w = setupCard();
    await w.trashFrames({ ids: [idOf(2)] });
    await w.trashFrames({ ids: [idOf(1)] });
    w.journal.entries.length = 0;

    await w.restoreFrames({ ids: [idOf(1)], projectId: B.id });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'trashed/version', 'active/version']);
    expect(w.repo.versionsOf(idOf(1)).map((row) => row.projectId)).toEqual([B.id, B.id, B.id]);
    expect(w.journal.entries.map((entry) => entry.frameId)).toEqual([idOf(1), idOf(3)]);
    expect(w.memory.disk.has('E:\\bravo\\pic3.png')).toBe(true);
  });

  it('lets a version leave its card, for a card of its own in the other project', async () => {
    const w = setupCard();
    await w.trashFrames({ ids: [idOf(2)] });

    await w.restoreFrames({ ids: [idOf(2)], projectId: B.id });

    const left = w.repo.findById(idOf(2));
    expect(left).toMatchObject({ status: 'active', projectId: B.id });
    expect(left !== undefined && isMainFrame(left)).toBe(true);
    expect(cardOf(w, 2)).toMatch(/^crd_/);
    expect(stateOf(w, 1, 3)).toEqual(['active/main', 'active/version']);
  });
});

describe('a card in the anonymous session', () => {
  const container = (n: number): string =>
    `${SESSION.outputRoot.win}\\frm_000000000${String(n)}.png`;
  const sessionFrame = (n: number, over: Partial<Frame> = {}): Frame =>
    frameOf(n, T1, {
      projectId: SESSION.id,
      files: {
        image: { win: container(n), wsl: '/x' },
        sidecar: { win: container(n), wsl: '/x' },
      },
      ...over,
    });
  /** Frame 1 (the main) and frame 2, made from it, in the session; each sealed in its container. */
  const setupSealed = async (options: Parameters<typeof setupMove>[1] = {}) => {
    const w = setupMove(
      [
        sessionFrame(1),
        sessionFrame(2, { cardId: idOf(1), main: false, parentId: idOf(1) }),
        sessionFrame(3, { cardId: idOf(1), main: false, parentId: idOf(1) }),
      ],
      { session: (disk) => sealedFilesOver(disk).pictures, ...options },
    );
    for (const n of [1, 2, 3]) {
      w.memory.disk.delete(container(n));
      await w.session?.write(container(n), '{}', markedPicture());
    }
    return w;
  };

  it('keeps the main alone: it leaves its card with no link to the session, and the card that stays gets a main', async () => {
    const w = await setupSealed();

    await w.moveFrames({ ids: [idOf(1)], projectId: B.id });

    const kept = w.repo.findById(idOf(1));
    expect(kept).toMatchObject({ projectId: B.id, status: 'active', parentId: null });
    expect(kept !== undefined && isMainFrame(kept)).toBe(true);
    expect(kept?.cardId).toMatch(/^crd_/);
    // no base to hand the card to: the newest version takes it
    expect(stateOf(w, 2, 3)).toEqual(['active/version', 'active/main']);
    expect(w.repo.findById(idOf(2))).toMatchObject({ projectId: SESSION.id });
    expect(w.repo.versionsOf(idOf(1)).map((row) => row.id)).toEqual([idOf(2), idOf(3)]);
  });

  it('keeps a version alone the same way: the main stays in the session', async () => {
    const w = await setupSealed();

    await w.moveFrames({ ids: [idOf(2)], projectId: B.id });

    const kept = w.repo.findById(idOf(2));
    expect(kept).toMatchObject({ projectId: B.id, parentId: null });
    expect(kept?.cardId).toMatch(/^crd_/);
    expect(kept !== undefined && isMainFrame(kept)).toBe(true);
    expect(stateOf(w, 1, 3)).toEqual(['active/main', 'active/version']);
  });

  it('deletes the whole card when its main is deleted', async () => {
    const w = await setupSealed();

    await expect(w.purgeFrames({ ids: [idOf(1)] })).resolves.toMatchObject({ purged: 3 });

    expect(stateOf(w, 1, 2, 3)).toEqual(['purged/main', 'purged/version', 'purged/version']);
  });

  it('deletes one version with versionOnly, and a main that goes passes the card to its base', async () => {
    const w = await setupSealed();
    w.repo.setMain(idOf(2));

    await expect(w.purgeFrames({ ids: [idOf(2)], versionOnly: true })).resolves.toMatchObject({
      purged: 1,
    });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'purged/version', 'active/version']);
    expect(w.bus.events.find((event) => event.type === 'frame.mainChanged')?.data).toMatchObject({
      main: { id: idOf(1) },
      previousId: idOf(2),
    });
  });

  it('hands the card back to a main whose files cannot go', async () => {
    const w = await setupSealed();
    w.repo.setMain(idOf(2));
    const real = w.memory.remove.bind(w.memory);
    w.state.files = {
      ...w.memory,
      remove: (path) => (path === container(2) ? Promise.reject(new Error('locked')) : real(path)),
    };

    await expect(w.purgeFrames({ ids: [idOf(2)], versionOnly: true })).rejects.toThrow('locked');

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/version', 'active/main', 'active/version']);
  });
});
