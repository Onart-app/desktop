/** `frames.duplicate` over the fakes: the copy's files, name, record, marks and place, and every refusal before a write. */
import { describe, expect, it } from 'vitest';

import { AppError } from '@onart/contracts';

import { idOf } from '../../testing/frame-actions-world.ts';
import { A, B, SESSION, T1, frameOf, setupMove, textOf } from '../../testing/move-world.ts';

import type { MoveWorld } from '../../testing/move-world.ts';
import type { FrameFiles } from './ports.ts';
import type { Frame } from '@onart/contracts';

/** A frame of project B, its picture under B's root. */
const inB = (n: number): Frame =>
  frameOf(n, T1, {
    projectId: B.id,
    files: {
      image: { win: `E:\\bravo\\pic${String(n)}.png`, wsl: `/mnt/e/bravo/pic${String(n)}.png` },
      sidecar: { win: `E:\\bravo\\pic${String(n)}.json`, wsl: `/mnt/e/bravo/pic${String(n)}.json` },
    },
  });

/** The project's active mains in the order the gallery lists them. */
const standing = (w: MoveWorld, projectId: string): string[] =>
  w.repo.listOrder(projectId as Frame['projectId']).map((row) => row.id);

/** The world's files seen through `over`: the lever a test uses to fail a step. */
const through = (w: MoveWorld, over: Partial<FrameFiles>): void => {
  w.state.files = new Proxy(w.memory, {
    get: (target, key, receiver) =>
      Reflect.get(key in over ? over : target, key, receiver) as unknown,
  });
};

describe('duplicateFrames', () => {
  it('copies the picture and the sidecar beside the original and keeps every parameter', async () => {
    const w = setupMove([frameOf(7, T1)]);
    const { items } = await w.duplicateFrames({ ids: [idOf(7)] });

    const [copy] = items;
    expect(copy).toMatchObject({
      id: idOf(1),
      status: 'active',
      projectId: A.id,
      turnId: T1.id,
      threadId: T1.threadId,
      seed: 7,
      prompt: 'a lighthouse at dusk',
      key: '7'.repeat(64),
      jobId: 'job_aaaaaaaaaa',
      author: 'user',
      createdAt: '2026-10-18T09:00:00.000Z',
    });
    expect(copy?.files.image.win).toBe('E:\\alpha\\pic7_copy.png');
    expect(copy?.files.sidecar.win).toBe('E:\\alpha\\pic7_copy.json');
    expect(w.memory.disk.has('E:\\alpha\\pic7_copy.png')).toBe(true);
    expect(w.memory.disk.has('E:\\alpha\\pic7.png')).toBe(true);
    expect(textOf(w, 'E:\\alpha\\pic7_copy.json')).toMatchObject({
      sidecarVersion: 1,
      id: idOf(1),
      seed: 7,
      files: { image: { win: 'E:\\alpha\\pic7_copy.png' } },
    });
    expect(w.repo.findById(idOf(1))).toEqual(copy);
    expect(w.bus.events.map((event) => event.type)).toEqual(['frame.created', 'frames.reordered']);
  });

  it('starts the copy clean: no vote, star, comment, collection or card, and leaves the original as it was', async () => {
    const w = setupMove([frameOf(7, T1, { vote: 'like', favorite: true, comment: 'keep this' })]);
    const { items } = await w.duplicateFrames({ ids: [idOf(7)] });

    const [copy] = items;
    expect(copy).not.toHaveProperty('vote');
    expect(copy?.favorite ?? false).toBe(false);
    expect(copy?.comment ?? null).toBeNull();
    expect(copy?.cardId).toBeUndefined();
    expect(copy?.versionCount).toBeUndefined();
    expect(w.repo.findById(idOf(7))).toMatchObject({
      vote: 'like',
      favorite: true,
      comment: 'keep this',
    });
  });

  it('names a copy of a copy _copy_v2, never _copy_copy, and a repeated id copies once', async () => {
    const w = setupMove([frameOf(7, T1)]);
    await w.duplicateFrames({ ids: [idOf(7)] });
    const again = await w.duplicateFrames({ ids: [idOf(7), idOf(7)] });
    const ofCopy = await w.duplicateFrames({ ids: [idOf(1)] });

    expect(again.items.map((item) => item.files.image.win)).toEqual([
      'E:\\alpha\\pic7_copy_v2.png',
    ]);
    expect(ofCopy.items.map((item) => item.files.image.win)).toEqual([
      'E:\\alpha\\pic7_copy_v3.png',
    ]);
  });

  it('gives two copies that want one name two names in one batch', async () => {
    const named = (n: number, name: string): Frame =>
      frameOf(n, T1, {
        files: {
          image: { win: `E:\\alpha\\${name}.png`, wsl: `/mnt/e/alpha/${name}.png` },
          sidecar: { win: `E:\\alpha\\${name}.json`, wsl: `/mnt/e/alpha/${name}.json` },
        },
      });
    const w = setupMove([named(7, 'pic'), named(8, 'pic_copy')]);

    const { items } = await w.duplicateFrames({ ids: [idOf(7), idOf(8)] });

    expect(items.map((item) => item.files.image.win)).toEqual([
      'E:\\alpha\\pic_copy_v2.png',
      'E:\\alpha\\pic_copy_v3.png',
    ]);
  });

  it('stands each copy right after its own original, over two projects, announcing in order', async () => {
    const w = setupMove([frameOf(7, T1), frameOf(8, T1), frameOf(9, T1), inB(6), inB(5)]);
    expect(standing(w, A.id)).toEqual([idOf(9), idOf(8), idOf(7)]);

    const { items } = await w.duplicateFrames({ ids: [idOf(8), idOf(5), idOf(7)] });

    expect(items.map((item) => item.id)).toEqual([idOf(1), idOf(2), idOf(3)]);
    expect(standing(w, A.id)).toEqual([idOf(9), idOf(8), idOf(1), idOf(7), idOf(3)]);
    expect(standing(w, B.id)).toEqual([idOf(5), idOf(2), idOf(6)]);
    expect(w.bus.events.map((event) => [event.type, event.data])).toEqual([
      ['frame.created', items[0]],
      ['frame.created', items[1]],
      ['frame.created', items[2]],
      ['frames.reordered', { projectId: A.id }],
      ['frames.reordered', { projectId: B.id }],
    ]);
  });

  it('copies a version that is not its card main as a card of its own, after the main', async () => {
    const w = setupMove([
      frameOf(7, T1),
      frameOf(8, T1, { cardId: idOf(7), main: false }),
      frameOf(9, T1),
    ]);
    const { items } = await w.duplicateFrames({ ids: [idOf(8)] });

    expect(items[0]?.cardId).toBeUndefined();
    expect(items[0]?.main).toBeUndefined();
    expect(standing(w, A.id)).toEqual([idOf(9), idOf(7), idOf(1)]);
    expect(w.repo.versionsOf(idOf(7)).map((row) => row.id)).toEqual([idOf(7), idOf(8)]);
  });

  describe('refusals, before any file or row is written', () => {
    const untouched = (w: MoveWorld, disk: Map<string, unknown>, rows: number) => {
      expect(new Map(w.memory.disk)).toEqual(disk);
      expect(w.repo.rows).toHaveLength(rows);
      expect(w.bus.events).toEqual([]);
    };

    it('NOT_FOUND for an unknown id, INVALID_INPUT for a frame in the trash', async () => {
      const w = setupMove([frameOf(7, T1), frameOf(8, T1, { status: 'trashed' })]);
      const disk = new Map(w.memory.disk);

      await expect(w.duplicateFrames({ ids: [idOf(7), idOf(9)] })).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(w.duplicateFrames({ ids: [idOf(7), idOf(8)] })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        details: { id: idOf(8), status: 'trashed' },
      });
      untouched(w, disk, 2);
    });

    it('CONFLICT session for a frame of the anonymous session', async () => {
      const w = setupMove([frameOf(7, T1), frameOf(8, T1, { projectId: SESSION.id })]);
      const disk = new Map(w.memory.disk);

      await expect(w.duplicateFrames({ ids: [idOf(7), idOf(8)] })).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'session', ids: [idOf(8)] },
      });
      untouched(w, disk, 2);
    });

    it('CONFLICT unreachable for a drive that is not there, and unreadable for one that did not answer', async () => {
      const w = setupMove([frameOf(7, T1), inB(5)]);
      const disk = new Map(w.memory.disk);
      w.memory.unplug('E:\\');
      await expect(w.duplicateFrames({ ids: [idOf(7), idOf(5)] })).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'unreachable', ids: [idOf(7), idOf(5)] },
      });
      w.memory.plug('E:\\');

      through(w, {
        exists: (path) =>
          path === 'E:\\'
            ? Promise.reject(new AppError('INTERNAL', 'no answer'))
            : w.memory.exists(path),
      });
      await expect(w.duplicateFrames({ ids: [idOf(7)] })).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'unreadable', ids: [idOf(7)] },
      });
      untouched(w, disk, 2);
    });
  });

  it('writes all rows or none: a failing insert at row 2 of 3 leaves no row, no file and no event', async () => {
    const w = setupMove([frameOf(7, T1), frameOf(8, T1), frameOf(9, T1)]);
    const disk = new Map(w.memory.disk);
    const order = standing(w, A.id);
    let inserts = 0;
    w.state.frames = new Proxy(w.repo, {
      get: (target, key, receiver) =>
        key === 'insert'
          ? (...args: Parameters<typeof w.repo.insert>) => {
              inserts += 1;
              if (inserts === 2) {
                throw new AppError('INTERNAL', 'the database is locked');
              }
              target.insert(...args);
            }
          : (Reflect.get(target, key, receiver) as unknown),
    });

    await expect(w.duplicateFrames({ ids: [idOf(7), idOf(8), idOf(9)] })).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect(w.repo.rows).toHaveLength(3);
    expect(standing(w, A.id)).toEqual(order);
    expect(new Map(w.memory.disk)).toEqual(disk);
    expect(w.bus.events).toEqual([]);
  });

  it('never takes a file that appeared before the copy for its own: it fails and leaves that file', async () => {
    const w = setupMove([frameOf(7, T1), frameOf(8, T1)]);
    through(w, {
      copyIn: (source, target, options) => {
        if (target === 'E:\\alpha\\pic8_copy.png') {
          w.memory.disk.set(target, { text: 'the user put this here' });
        }
        return w.memory.copyIn(source, target, options);
      },
    });

    await expect(w.duplicateFrames({ ids: [idOf(7), idOf(8)] })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    expect(w.memory.disk.get('E:\\alpha\\pic8_copy.png')).toEqual({
      text: 'the user put this here',
    });
    expect(w.memory.disk.has('E:\\alpha\\pic7_copy.png')).toBe(false);
    expect(w.memory.disk.has('E:\\alpha\\pic7_copy.json')).toBe(false);
    expect(w.repo.rows).toHaveLength(2);
    expect(w.bus.events).toEqual([]);
  });

  it('removes the copies it made and writes no row when a file fails', async () => {
    const w = setupMove([frameOf(7, T1), frameOf(8, T1)]);
    const disk = new Map(w.memory.disk);
    let copies = 0;
    through(w, {
      copyIn: (source, target) => {
        copies += 1;
        return copies === 2
          ? Promise.reject(new AppError('INTERNAL', 'the disk is full'))
          : w.memory.copyIn(source, target);
      },
    });

    await expect(w.duplicateFrames({ ids: [idOf(7), idOf(8)] })).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect(new Map(w.memory.disk)).toEqual(disk);
    expect(w.repo.rows).toHaveLength(2);
    expect(w.bus.events).toEqual([]);
  });
});
