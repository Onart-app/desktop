import { describe, expect, it } from 'vitest';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';

import { idOf } from '../../testing/frame-actions-world.ts';
import { A, B, T1, frameOf, setupMove } from '../../testing/move-world.ts';
import { makeVolumeCheck } from './volumes.ts';

/** A disk error as Node throws it: `code` names it. */
const diskError = (code: string): Error =>
  Object.assign(new Error(`${code}: stat 'E:\\'`), { code });

/** `exists` of a disk whose drive root `E:\` throws `code` (the port's contract: a throw is any failure but «not there»). */
const rootThrowing =
  (code: string) =>
  (path: string): Promise<boolean> =>
    path === 'E:\\' ? Promise.reject(diskError(code)) : Promise.resolve(true);

describe('the volume check', () => {
  it.each(['EPERM', 'EACCES', 'EIO', 'UNKNOWN', 'EBUSY', 'ENOENT', 'ENOTDIR'])(
    'reads a root whose lookup throws %s as unreadable, not as absent',
    async (code) => {
      const check = makeVolumeCheck({ exists: rootThrowing(code) });

      await expect(check('E:\\a\\pic.png')).resolves.toBe('unreadable');
      await expect(check('D:\\a\\pic.png')).resolves.toBe('present');
    },
  );

  it('reads a throw the port wrapped as unreadable', async () => {
    const wrapped = new Error('File operation failed', { cause: diskError('ENOENT') });
    const check = makeVolumeCheck({ exists: () => Promise.reject(wrapped) });

    await expect(check('E:\\pic.png')).resolves.toBe('unreadable');
  });

  it('answers absent for a root that is not there, and present for one that is', async () => {
    const check = makeVolumeCheck({ exists: (path) => Promise.resolve(path === 'D:\\') });

    await expect(check('E:\\pic.png')).resolves.toBe('absent');
    await expect(check('D:\\pic.png')).resolves.toBe('present');
  });
});

/** Two trashed frames of project A, then `E:\` throws `code` for every read of the root, or answers `false` (not there) for `'absent'`. */
const trashedOnUnreadableDrive = async (code: string) => {
  const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
  await w.trashFrames({ ids: [idOf(1), idOf(2)] });
  const files = new Map(w.memory.disk);
  const exists = w.memory.exists.bind(w.memory);
  const root =
    code === 'absent' ? () => Promise.resolve(false) : () => Promise.reject(diskError(code));
  w.memory.exists = (path) => (path === 'E:\\' ? root() : exists(path));
  return { w, files };
};

describe.each(['EPERM', 'EIO', 'UNKNOWN'])('a drive whose root throws %s', (code) => {
  it('is refused by «forget»: the rows stay, and so do the files', async () => {
    const { w, files } = await trashedOnUnreadableDrive(code);

    await expect(w.purgeFrames({ ids: [idOf(1), idOf(2)], forget: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: {
        reason: 'unreadable',
        ids: expect.arrayContaining([idOf(1), idOf(2)]) as string[],
      },
    });

    expect(w.repo.rows.map((row) => row.status)).toEqual(['trashed', 'trashed']);
    expect(new Map(w.memory.disk)).toEqual(files);
  });

  it('refuses a named purge whole, and «Очистити кошик» leaves the frames and names them', async () => {
    const { w, files } = await trashedOnUnreadableDrive(code);

    await expect(w.purgeFrames({ ids: [idOf(1), idOf(2)] })).rejects.toMatchObject({
      details: { reason: 'unreadable' },
    });
    await expect(w.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID })).resolves.toEqual({
      purged: 0,
      ids: [],
      unreadable: expect.arrayContaining([idOf(1), idOf(2)]) as string[],
    });

    expect(w.repo.rows.map((row) => row.status)).toEqual(['trashed', 'trashed']);
    expect(new Map(w.memory.disk)).toEqual(files);
  });

  it('refuses a project’s delete before any file goes', async () => {
    const w = setupMove([frameOf(1, T1)]);
    const exists = w.memory.exists.bind(w.memory);
    w.memory.exists = (path) => (path === 'E:\\' ? Promise.reject(diskError(code)) : exists(path));

    await expect(w.purgeProject(A)).rejects.toMatchObject({
      details: { reason: 'unreadable', ids: [idOf(1)] },
    });

    expect(w.repo.findById(idOf(1))?.status).toBe('active');
  });

  it('refuses a move of a frame whose earlier move waits', async () => {
    const w = setupMove([frameOf(1, T1)]);
    const row = w.repo.findById(idOf(1));
    const from = { image: row?.files.image.win ?? '', sidecar: row?.files.sidecar.win ?? '' };
    w.repo.markMove(idOf(1), {
      from,
      to: { image: 'E:\\bravo\\pic1.png', sidecar: 'E:\\bravo\\pic1.json' },
    });
    const exists = w.memory.exists.bind(w.memory);
    w.memory.exists = (path) => (path === 'E:\\' ? Promise.reject(diskError(code)) : exists(path));

    await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'unreadable', ids: [idOf(1)] },
    });

    expect(w.repo.moves.size).toBe(1);
  });
});

describe('a drive whose root is not there', () => {
  it('is absent: «forget» ends the rows and leaves the files', async () => {
    const { w, files } = await trashedOnUnreadableDrive('absent');

    await expect(w.purgeFrames({ ids: [idOf(1), idOf(2)], forget: true })).resolves.toMatchObject({
      purged: 2,
    });

    expect(w.repo.rows.map((row) => row.status)).toEqual(['purged', 'purged']);
    expect(new Map(w.memory.disk)).toEqual(files);
  });
});
