import { describe, expect, it } from 'vitest';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';

import { A, T1, frameOf, setupMove } from '../../testing/move-world.ts';
import { idOf } from '../../testing/frame-actions-world.ts';

/** Two frames of project A, trashed; the drive `E:` that holds them (and the trash) is then taken off. */
const trashedOnAbsentDrive = async () => {
  const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
  await w.trashFrames({ ids: [idOf(1), idOf(2)] });
  const files = new Map(w.memory.disk);
  w.memory.unplug('E:\\');
  return { w, files };
};

describe('a purge with the drive off (a missing file is gone only while its drive is there)', () => {
  it('refuses named frames before anything is deleted, naming them', async () => {
    const { w, files } = await trashedOnAbsentDrive();

    await expect(w.purgeFrames({ ids: [idOf(1), idOf(2)] })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: {
        reason: 'unreachable',
        ids: expect.arrayContaining([idOf(1), idOf(2)]) as string[],
      },
    });

    expect(w.repo.findById(idOf(1))?.status).toBe('trashed');
    expect(w.repo.findById(idOf(2))?.status).toBe('trashed');
    expect(new Map(w.memory.disk)).toEqual(files);
  });

  it('leaves the frames in the trash when the whole trash is emptied', async () => {
    const { w } = await trashedOnAbsentDrive();

    await expect(w.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID })).resolves.toEqual({
      purged: 0,
      ids: [],
      unreachable: expect.arrayContaining([idOf(1), idOf(2)]) as string[],
    });

    expect(w.repo.rows.map((row) => row.status)).toEqual(['trashed', 'trashed']);
  });

  it('still ends a row whose file is gone while the drive is there (the user deleted it)', async () => {
    const w = setupMove([frameOf(1, T1)]);
    await w.trashFrames({ ids: [idOf(1)] });
    const row = w.repo.findById(idOf(1));
    w.memory.disk.delete(row?.files.image.win ?? '');

    await expect(w.purgeFrames({ ids: [idOf(1)] })).resolves.toMatchObject({ purged: 1 });

    expect(w.repo.findById(idOf(1))?.status).toBe('purged');
  });

  it('forgets the rows and leaves the files where they are, also for a frame still live', async () => {
    const { w, files } = await trashedOnAbsentDrive();
    const live = setupMove([frameOf(1, T1)]);
    live.memory.unplug('E:\\');

    await expect(w.purgeFrames({ ids: [idOf(1), idOf(2)], forget: true })).resolves.toMatchObject({
      purged: 2,
    });
    await expect(live.purgeFrames({ ids: [idOf(1)], forget: true })).resolves.toMatchObject({
      purged: 1,
    });

    expect(w.repo.rows.map((row) => row.status)).toEqual(['purged', 'purged']);
    expect(live.repo.findById(idOf(1))?.status).toBe('purged');
    expect(new Map(w.memory.disk)).toEqual(files);
  });

  it('refuses a project’s delete before any file goes, naming the frames', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
    const files = new Map(w.memory.disk);
    w.memory.unplug('E:\\');

    await expect(w.purgeProject(A)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: {
        reason: 'unreachable',
        ids: expect.arrayContaining([idOf(1), idOf(2)]) as string[],
      },
    });

    expect(w.repo.rows.map((row) => row.status)).toEqual(['active', 'active']);
    expect(new Map(w.memory.disk)).toEqual(files);
  });
});

/** One frame of project A whose earlier move waits to be put back (a mark with `from`) while every drive is there. */
const unsettledFrame = () => {
  const w = setupMove([frameOf(1, T1)]);
  const row = w.repo.findById(idOf(1));
  const from = { image: row?.files.image.win ?? '', sidecar: row?.files.sidecar.win ?? '' };
  w.repo.markMove(idOf(1), {
    from,
    to: { image: 'E:\\bravo\\pic1.png', sidecar: 'E:\\bravo\\pic1.json' },
  });
  return w;
};

describe('a frame whose move waits on a drive that is there', () => {
  it('is refused as unsettled by a delete and by «forget», and its row and mark stay', async () => {
    const w = unsettledFrame();

    await expect(w.purgeFrames({ ids: [idOf(1)], forget: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'unsettled', ids: [idOf(1)] },
    });
    await expect(w.purgeProject(A)).rejects.toMatchObject({
      details: { reason: 'unsettled', ids: [idOf(1)] },
    });

    expect(w.repo.findById(idOf(1))?.status).not.toBe('purged');
    expect(w.repo.moves.size).toBe(1);
  });

  it('is refused as unsettled by a named purge, and left by «Очистити кошик» with its own list', async () => {
    const w = setupMove([frameOf(1, T1)]);
    await w.trashFrames({ ids: [idOf(1)] });
    const row = w.repo.findById(idOf(1));
    const there = { image: row?.files.image.win ?? '', sidecar: row?.files.sidecar.win ?? '' };
    w.repo.markMove(idOf(1), { from: there, to: there });

    await expect(w.purgeFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
      details: { reason: 'unsettled', ids: [idOf(1)] },
    });
    await expect(w.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID })).resolves.toEqual({
      purged: 0,
      ids: [],
      unsettled: [idOf(1)],
    });

    expect(w.repo.findById(idOf(1))?.status).toBe('trashed');
  });

  it('is forgotten once its drive is gone: a drive that is not there is the way out', async () => {
    const w = unsettledFrame();
    w.memory.unplug('E:\\');

    await expect(w.purgeFrames({ ids: [idOf(1)], forget: true })).resolves.toMatchObject({
      purged: 1,
    });

    expect(w.repo.findById(idOf(1))?.status).toBe('purged');
    expect(w.repo.moves.size).toBe(0);
  });

  it('refuses «forget» for a waiting move whose target drive is gone while its source file is on a drive that is there', async () => {
    const w = setupMove([frameOf(1, T1)]);
    const row = w.repo.findById(idOf(1));
    const from = { image: row?.files.image.win ?? '', sidecar: row?.files.sidecar.win ?? '' };
    w.repo.markMove(idOf(1), {
      from,
      to: { image: 'D:\\bravo\\pic1.png', sidecar: 'D:\\bravo\\pic1.json' },
    });
    w.memory.unplug('D:\\');
    const files = new Map(w.memory.disk);

    await expect(w.purgeFrames({ ids: [idOf(1)], forget: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'reachable', ids: [idOf(1)] },
    });
    await expect(w.purgeProject(A)).rejects.toMatchObject({
      details: { reason: 'unreachable', ids: [idOf(1)] },
    });

    expect(w.repo.findById(idOf(1))?.status).toBe('active');
    expect(w.repo.moves.size).toBe(1);
    expect(new Map(w.memory.disk)).toEqual(files);
  });

  it('refuses «forget» while the start move’s own mark points at a drive that is there, the row’s drive gone', async () => {
    const w = setupMove([frameOf(1, T1)]);
    w.repo.markMove(idOf(1), {
      to: { image: 'D:\\gallery\\_trash\\pic1.png', sidecar: 'D:\\gallery\\_trash\\pic1.json' },
    });
    w.memory.unplug('E:\\');

    await expect(w.purgeFrames({ ids: [idOf(1)], forget: true })).rejects.toMatchObject({
      details: { reason: 'reachable', ids: [idOf(1)] },
    });

    expect(w.repo.findById(idOf(1))?.status).toBe('active');
  });

  it('refuses «forget» for a frame on a drive that is there, and takes nothing of the call', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
    await w.trashFrames({ ids: [idOf(1), idOf(2)] });
    const files = new Map(w.memory.disk);

    await expect(w.purgeFrames({ ids: [idOf(1), idOf(2)], forget: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'reachable', ids: expect.arrayContaining([idOf(1), idOf(2)]) as string[] },
    });

    expect(w.repo.rows.map((row) => row.status)).toEqual(['trashed', 'trashed']);
    expect(new Map(w.memory.disk)).toEqual(files);
  });
});

describe('a drive taken off in the middle of a purge', () => {
  it('leaves the row trashed: the delete that read the missing file as gone did not delete it', async () => {
    const w = setupMove([frameOf(1, T1)]);
    await w.trashFrames({ ids: [idOf(1)] });
    const remove = w.memory.remove.bind(w.memory);
    w.memory.remove = (path) => {
      w.memory.unplug('E:\\');
      return remove(path);
    };

    await expect(w.purgeFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'unreachable', ids: [idOf(1)] },
    });

    expect(w.repo.findById(idOf(1))?.status).toBe('trashed');
  });

  it('is seen at the second frame too: a root is asked after each frame’s deletes, never once for all', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
    await w.trashFrames({ ids: [idOf(1), idOf(2)] });
    const remove = w.memory.remove.bind(w.memory);
    let removed = 0;
    w.memory.remove = (path) => {
      removed += 1;
      if (removed === 3) {
        w.memory.unplug('E:\\');
      }
      return remove(path);
    };

    await expect(w.purgeFrames({ ids: [idOf(1), idOf(2)] })).rejects.toMatchObject({
      details: { reason: 'unreachable' },
    });

    expect(w.repo.rows.map((row) => row.status).toSorted()).toEqual(['purged', 'trashed']);
  });
});
