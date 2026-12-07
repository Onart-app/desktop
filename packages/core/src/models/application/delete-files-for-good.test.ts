import { describe, expect, it } from 'vitest';
import { UNDO_WINDOW_MS } from '@onart/contracts';

import { MINE, setup } from '../testing/delete-files-world.ts';

/** The microtask hops a window's end takes to settle (the fake timers fire at once, the purge then awaits the ports). */
const settle = async (): Promise<void> => {
  for (let hop = 0; hop < 30; hop += 1) {
    await Promise.resolve();
  }
};

const BIN_PATH = 'E:\\Models/loras/mine.safetensors';

describe('makeDeleteFiles — a file of his the bin cannot hold, confirmed for good', () => {
  it.each(['too-big', 'off'] as const)(
    'holds it when the bin says %s and deletes it for good at the window’s end, never asking the bin',
    async (verdict) => {
      const { deletion, holding, timers, recycler, cleaned } = setup();
      if (verdict === 'off') {
        recycler.off = true;
      } else {
        recycler.limit = 6;
      }
      await expect(deletion.deleteFile('lora', MINE, true)).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      expect(holding.holds.size).toBe(0);

      await deletion.deleteFile('lora', { ...MINE, forGood: true }, true);
      expect([...holding.holds.values()][0]?.files).toMatchObject([{ his: true, forGood: true }]);
      timers.advance(UNDO_WINDOW_MS);
      await settle();

      expect(holding.deleted.map((file) => file.name)).toEqual(['mine.safetensors']);
      expect(holding.home).toEqual([]);
      expect(recycler.recycled).toEqual([]);
      expect(cleaned.flat().map((file) => file.name)).toEqual(['mine.safetensors']);
    },
  );

  it('brings it back with the undo inside the window and deletes nothing', async () => {
    const { deletion, holding, timers, recycler } = setup();
    recycler.limit = 6;
    const done = await deletion.deleteFile('lora', { ...MINE, forGood: true }, true);

    expect(await deletion.undo(done.holdId)).toEqual({
      restored: [{ name: 'mine.safetensors', bytes: 7 }],
    });
    timers.advance(UNDO_WINDOW_MS * 2);
    await settle();
    expect(holding.deleted).toEqual([]);
  });

  it('keeps the confirmation through a refused undo: the window’s end still deletes it for good', async () => {
    const { deletion, holding, timers, recycler } = setup();
    recycler.limit = 6;
    const done = await deletion.deleteFile('lora', { ...MINE, forGood: true }, true);
    holding.taken.add('E:\\Models/loras/mine.safetensors');

    await expect(deletion.undo(done.holdId)).rejects.toMatchObject({ code: 'CONFLICT' });
    holding.taken.clear();
    timers.advance(UNDO_WINDOW_MS);
    await settle();

    expect(holding.deleted.map((file) => file.name)).toEqual(['mine.safetensors']);
    expect(recycler.recycled).toEqual([]);
  });

  it('takes the confirmation of a whole hand-placed model the same way, and an agent stays refused with it', async () => {
    const { deletion, holding, timers, recycler } = setup();
    recycler.limit = 6;
    await expect(deletion.deleteModel('lora', 'mine.safetensors', true)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(
      deletion.deleteModel('lora', 'mine.safetensors', false, true),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    await deletion.deleteModel('lora', 'mine.safetensors', true, true);
    timers.advance(UNDO_WINDOW_MS);
    await settle();

    expect(holding.deleted.map((file) => file.name)).toEqual(['mine.safetensors']);
    expect(recycler.recycled).toEqual([]);
  });

  it('never deletes a file the bin can hold: it goes to the bin with or without the confirmation', async () => {
    const { deletion, holding, timers, recycler } = setup();
    await deletion.deleteFile('lora', { ...MINE, forGood: true }, true);
    expect([...holding.holds.values()][0]?.files[0]?.forGood).toBeUndefined();

    timers.advance(UNDO_WINDOW_MS);
    await settle();

    expect(recycler.recycled).toEqual([BIN_PATH]);
    expect(holding.deleted).toEqual([]);
  });

  it('sends a confirmed file to the bin when the bin can hold it by the window’s end', async () => {
    const { deletion, holding, timers, recycler } = setup();
    recycler.limit = 6;
    await deletion.deleteFile('lora', { ...MINE, forGood: true }, true);
    recycler.limit = Number.POSITIVE_INFINITY;

    timers.advance(UNDO_WINDOW_MS);
    await settle();

    expect(recycler.recycled).toEqual([BIN_PATH]);
    expect(holding.deleted).toEqual([]);
  });

  it('asks nothing of an agent: FORBIDDEN, confirmed or not, and nothing moves', async () => {
    const { deletion, holding, recycler } = setup();
    recycler.limit = 6;

    await expect(deletion.deleteFile('lora', { ...MINE, forGood: true })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(holding.events).toEqual([]);
  });
});
