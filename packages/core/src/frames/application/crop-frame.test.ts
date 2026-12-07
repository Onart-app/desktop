/** `frames.crop` over the fakes: the child's pixels, record and place, the source untouched, and the refusals before a write. */
import { describe, expect, it } from 'vitest';

import { idOf } from '../../testing/frame-actions-world.ts';
import { A, SESSION, T1, frameOf, setupMove, textOf } from '../../testing/move-world.ts';
import { fakeImageBytes } from '../testing/index.ts';

import type { Frame } from '@onart/contracts';

/** A 512 × 640 frame whose picture has bytes, so it can be cut. */
const cuttable = (n: number, over: Partial<Frame> = {}) => {
  const frame = frameOf(n, T1, { vote: 'like', comment: 'keep this', ...over });
  const w = setupMove([frame]);
  const bytes = fakeImageBytes({ width: 512, height: 640, alpha: true, salt: 'source' });
  w.memory.disk.set(frame.files.image.win, { ...w.memory.disk.get(frame.files.image.win), bytes });
  return { w, frame, bytes };
};

describe('cropFrame', () => {
  it('makes a child of exactly the rectangle with the source parameters, beside the source, and leaves the source as it was', async () => {
    const { w, frame, bytes } = cuttable(7);
    const child = await w.cropFrame({
      id: frame.id,
      rect: { left: 10, top: 20, width: 100, height: 50 },
    });

    expect(child).toMatchObject({
      id: idOf(1),
      status: 'active',
      mode: 'crop',
      parentId: frame.id,
      width: 100,
      height: 50,
      projectId: A.id,
      turnId: T1.id,
      seed: 7,
      prompt: 'a lighthouse at dusk',
      author: 'user',
      transparent: frame.transparent,
    });
    expect(child).not.toHaveProperty('jobId');
    expect(child).not.toHaveProperty('vote');
    expect(child.comment ?? null).toBeNull();
    expect(child.cardId).toBeUndefined();
    expect(child.files.image.win).toBe('E:\\alpha\\pic7_crop.png');
    expect(w.memory.disk.get('E:\\alpha\\pic7_crop.png')?.info).toMatchObject({
      width: 100,
      height: 50,
    });
    expect(textOf(w, 'E:\\alpha\\pic7_crop.json')).toMatchObject({
      id: idOf(1),
      mode: 'crop',
      parentId: frame.id,
      width: 100,
      height: 50,
    });
    expect(w.repo.findById(idOf(1))).toEqual(child);
    expect(w.repo.listOrder(A.id).map((row) => row.id)).toEqual([frame.id, idOf(1)]);
    expect(w.bus.events.map((event) => event.type)).toEqual(['frame.created', 'frames.reordered']);

    expect(w.repo.findById(frame.id)).toMatchObject({
      vote: 'like',
      comment: 'keep this',
      width: 512,
      height: 640,
    });
    expect(w.memory.disk.get(frame.files.image.win)?.bytes).toBe(bytes);
    expect(textOf(w, frame.files.sidecar.win)).toEqual({ id: frame.id, old: true });
  });

  it('crops one pixel, a rectangle at the far edge, and a crop of a crop under a name of its own', async () => {
    const { w, frame } = cuttable(7);
    const edge = await w.cropFrame({
      id: frame.id,
      rect: { left: 511, top: 639, width: 1, height: 1 },
    });
    expect(edge).toMatchObject({ width: 1, height: 1 });
    const again = await w.cropFrame({
      id: frame.id,
      rect: { left: 0, top: 0, width: 5, height: 5 },
    });
    expect(again.files.image.win).toBe('E:\\alpha\\pic7_crop_v2.png');
  });

  it('leaves no file and no row when the index refuses the child, and the source as it was', async () => {
    const { w, frame, bytes } = cuttable(7);
    const before = [...w.memory.disk.keys()];
    w.repo.insert = () => {
      throw new Error('disk full');
    };

    await expect(
      w.cropFrame({ id: frame.id, rect: { left: 0, top: 0, width: 5, height: 5 } }),
    ).rejects.toThrow('disk full');

    expect([...w.memory.disk.keys()]).toEqual(before);
    expect(w.repo.listOrder(A.id).map((row) => row.id)).toEqual([frame.id]);
    expect(w.memory.disk.get(frame.files.image.win)?.bytes).toBe(bytes);
    expect(w.bus.events).toEqual([]);
  });

  it('refuses a rectangle outside the picture, a frame in the trash and a session frame, writing nothing', async () => {
    const { w, frame } = cuttable(7);
    const before = w.memory.disk.size;
    await expect(
      w.cropFrame({ id: frame.id, rect: { left: 500, top: 0, width: 20, height: 20 } }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', details: { reason: 'outside' } });
    w.repo.update({ ...frame, status: 'trashed' });
    await expect(
      w.cropFrame({ id: frame.id, rect: { left: 0, top: 0, width: 5, height: 5 } }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(w.memory.disk.size).toBe(before);
    expect(w.bus.events).toEqual([]);

    const sealed = cuttable(8, { projectId: SESSION.id });
    await expect(
      sealed.w.cropFrame({ id: sealed.frame.id, rect: { left: 0, top: 0, width: 5, height: 5 } }),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'session' } });
  });

  it('answers an agent’s crop, vote and trash of a session frame as an unknown frame, with no word of the session', async () => {
    const sealed = cuttable(8, { projectId: SESSION.id });
    const { id } = sealed.frame;
    const author = 'agent:cli';
    const unknown = { code: 'NOT_FOUND', message: `No frame ${id}`, details: { id } };
    await expect(
      sealed.w.cropFrame({ id, rect: { left: 0, top: 0, width: 5, height: 5 }, author }),
    ).rejects.toMatchObject(unknown);
    await expect(sealed.w.voteFrames({ ids: [id], vote: 'like', author })).rejects.toMatchObject(
      unknown,
    );
    await expect(sealed.w.trashFrames({ ids: [id], author })).rejects.toMatchObject(unknown);
    await expect(sealed.w.trashFrames({ ids: [id] })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'anonymous' },
    });
  });
});
