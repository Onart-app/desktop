import { describe, expect, it } from 'vitest';
import { AppError, UNDO_WINDOW_MS } from '@onart/contracts';

import { makeManualTimers } from '../../system/testing/index.ts';
import { makeFakeRecycler, makeMemoryHolding } from '../testing/index.ts';
import { helperInventory, llmInventory } from './deletion-inventory.ts';
import { makeDeleteFiles } from './delete-files.ts';
import { A, B, MINE, SHA, setup } from '../testing/delete-files-world.ts';

describe('makeDeleteFiles', () => {
  it('holds the files, names the profiles, and purges and cleans after the window', async () => {
    const { deletion, holding, timers, cleaned, changes } = setup();
    const result = await deletion.deleteModel('lora', A);
    expect(result).toMatchObject({
      removed: [{ name: A, bytes: 5 }],
      kept: [],
      profiles: ['Portrait'],
      freedBytes: 5,
      broken: [],
    });
    expect(holding.holds.size).toBe(1);
    expect(changes).toHaveLength(1);
    timers.advance(UNDO_WINDOW_MS - 1);
    expect(holding.holds.size).toBe(1);
    timers.advance(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(holding.holds.size).toBe(0);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0]?.[0]).toMatchObject({ name: A, sha256: SHA, kind: 'lora' });
  });

  it('tells the holding folder which folders a queued download writes into, and refuses a file that is on the chain', async () => {
    const { deletion, holding } = setup(false, [B]);
    await deletion.deleteModel('lora', A);
    expect(holding.kept).toEqual([['loras/hf/o/r']]);
    await expect(deletion.deleteModel('lora', B)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'downloading' },
    });
  });

  it('undo brings the files back, ends the purge and tells the views again', async () => {
    const { deletion, holding, timers, cleaned, changes } = setup();
    const { holdId } = await deletion.deleteModel('lora', A);
    expect(await deletion.undo(holdId)).toEqual({ restored: [{ name: A, bytes: 5 }] });
    expect(changes).toHaveLength(2);
    timers.advance(UNDO_WINDOW_MS * 2);
    expect(cleaned).toEqual([]);
    expect(holding.holds.size).toBe(0);
    await expect(deletion.undo(holdId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses an undo whose path was taken, and keeps the hold until a new window ends', async () => {
    const { deletion, holding, timers } = setup();
    const { holdId } = await deletion.deleteModel('lora', A);
    holding.taken.add(`E:\\Models/loras/hf/o/r/a.safetensors`);
    await expect(deletion.undo(holdId)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'occupied' },
    });
    expect(holding.holds.size).toBe(1);
    timers.advance(UNDO_WINDOW_MS);
    await Promise.resolve();
    await Promise.resolve();
    expect(holding.holds.size).toBe(0);
  });

  it('refuses a file a job needs, and a hand-placed model to anyone but him, holding nothing', async () => {
    const mine = setup();
    await expect(mine.deletion.deleteModel('lora', 'mine.safetensors')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(mine.holding.holds.size).toBe(0);
    const busy = setup(true);
    await expect(busy.deletion.deleteModel('lora', A)).rejects.toMatchObject({
      details: { reason: 'busy' },
    });
    expect(busy.holding.holds.size).toBe(0);
    await expect(setup().deletion.deleteModel('lora', 'nope')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('makes room for a newer revision of the studio’s own download, though that revision is on the chain, and the undo brings the old one back', async () => {
    const { deletion, holding } = setup(false, [A]);
    await expect(deletion.deleteModel('lora', A)).rejects.toMatchObject({
      details: { reason: 'downloading' },
    });

    await expect(deletion.checkReplace('lora', A)).resolves.toBeUndefined();
    expect(holding.holds.size).toBe(0);
    const room = await deletion.makeRoom('lora', A);

    expect(room.sha256).toBe(SHA);
    expect(holding.holds.size).toBe(1);
    expect(holding.kept).toEqual([['loras/hf/o/r']]);
    await deletion.undo(room.holdId);
    expect(holding.holds.size).toBe(0);
  });

  it('never makes room by a file that is not provably the studio’s, one in a read-only root or one a job needs', async () => {
    for (const name of ['mine.safetensors', 'desktop.safetensors']) {
      const { deletion, holding } = setup();
      await expect(deletion.makeRoom('lora', name)).rejects.toMatchObject({
        details: { reason: 'outdated' },
      });
      expect(holding.holds.size).toBe(0);
    }
    const busy = setup(true);
    await expect(busy.deletion.makeRoom('lora', A)).rejects.toMatchObject({
      details: { reason: 'busy' },
    });
    expect(busy.holding.holds.size).toBe(0);
    // a server that cannot be ended, a call running on it, keeps the file where it is
    const running = setup(false, [], undefined, () =>
      Promise.reject(new AppError('CONFLICT', 'a call runs')),
    );
    await expect(running.deletion.makeRoom('lora', A)).rejects.toMatchObject({
      details: { reason: 'busy' },
    });
    expect(running.holding.holds.size).toBe(0);
  });

  it('purges the holds a stopped studio left, at start', async () => {
    const { deletion, holding, cleaned } = setup();
    await deletion.deleteModel('lora', A);
    deletion.stop();
    await deletion.boot();
    expect(holding.holds.size).toBe(0);
    expect(cleaned).toHaveLength(1);
  });

  it('purges only the holds that were there at the start, not one made while the purge runs', async () => {
    const { deletion, holding, cleaned } = setup();
    await deletion.deleteModel('lora', A);
    deletion.stop();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const purge = holding.purgeHolds.bind(holding);
    holding.purgeHolds = async (ids) => {
      await gate; // the purge is slow: a delete made now must survive it
      return purge(ids);
    };

    const booting = deletion.boot();
    const fresh = await deletion.deleteModel('lora', A);
    release();
    await booting;

    expect([...holding.holds.keys()]).toEqual([fresh.holdId]);
    expect(cleaned).toHaveLength(1);
  });
});

describe('makeDeleteFiles — deleteFileNamed', () => {
  const MM = 'm'.repeat(64);
  const PROJECTOR = 'hf/o/r/mmproj-F16.gguf';
  const disk = (id: string, sha256: string, pairSha256?: string) => ({
    id,
    root: 'E:\\Models',
    readOnly: false,
    bytes: 10,
    projector: id.includes('mmproj') ? (true as const) : undefined,
    sha256,
    origin: { repo: 'o/r', pairSha256 },
  });
  const build = () => {
    const part = llmInventory([
      disk('hf/o/r/model-Q4.gguf', 'a'.repeat(64), MM),
      disk(PROJECTOR, MM),
      { ...disk('mine-mmproj.gguf', 'c'.repeat(64)), origin: undefined },
    ]);
    return makeDeleteFiles({
      inventory: () => Promise.resolve({ ...part, busy: new Set() }),
      holding: makeMemoryHolding(),
      recycler: makeFakeRecycler(),
      cleanup: () => Promise.resolve(),
      profilesNaming: () => [],
      changed: () => undefined,
      timers: makeManualTimers(),
      onError: (error) => {
        throw error;
      },
    });
  };

  it('keeps a projector a quant pairs unless forced, and then names the quant that loses it', async () => {
    const deletion = build();
    await expect(deletion.deleteFileNamed('llm', { name: PROJECTOR })).rejects.toMatchObject({
      details: { reason: 'nothing-to-delete', kept: [{ name: PROJECTOR, why: 'shared' }] },
    });
    const done = await deletion.deleteFileNamed('llm', { name: PROJECTOR, force: true });
    expect(done).toMatchObject({ removed: [{ name: PROJECTOR }], broken: ['model-Q4.gguf'] });
  });

  it('keeps the projector a quant was picked to run with, not the one beside it', async () => {
    const PICKED = 'hf/o/r/mmproj-Q8_0.gguf';
    const part = llmInventory([
      { ...disk('hf/o/r/model-Q4.gguf', 'a'.repeat(64), MM), picked: 'mmproj-Q8_0.gguf' },
      disk(PROJECTOR, MM),
      disk(PICKED, 'd'.repeat(64)),
    ]);
    const deletion = makeDeleteFiles({
      inventory: () => Promise.resolve({ ...part, busy: new Set() }),
      holding: makeMemoryHolding(),
      recycler: makeFakeRecycler(),
      cleanup: () => Promise.resolve(),
      profilesNaming: () => [],
      changed: () => undefined,
      timers: makeManualTimers(),
      onError: (error) => {
        throw error;
      },
    });
    await expect(deletion.deleteFileNamed('llm', { name: PICKED })).rejects.toMatchObject({
      details: { kept: [{ name: PICKED, why: 'shared' }] },
    });
    const done = await deletion.deleteFileNamed('llm', { name: PROJECTOR });
    expect(done).toMatchObject({ removed: [{ name: PROJECTOR }] });
  });

  it('takes a projector the header names whatever its file is called', async () => {
    const part = llmInventory([
      { ...disk('hf/o/r/vision-F16.gguf', MM), projector: true as const },
    ]);
    const deletion = makeDeleteFiles({
      inventory: () => Promise.resolve({ ...part, busy: new Set() }),
      holding: makeMemoryHolding(),
      recycler: makeFakeRecycler(),
      cleanup: () => Promise.resolve(),
      profilesNaming: () => [],
      changed: () => undefined,
      timers: makeManualTimers(),
      onError: (error) => {
        throw error;
      },
    });
    const done = await deletion.deleteFileNamed('llm', { name: 'hf/o/r/vision-F16.gguf' });
    expect(done).toMatchObject({ removed: [{ name: 'hf/o/r/vision-F16.gguf' }] });
  });

  it('takes a hand-placed projector only on his act, and refuses a quant and a name nothing has', async () => {
    const deletion = build();
    await expect(
      deletion.deleteFileNamed('llm', { name: 'mine-mmproj.gguf', force: true }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(
      await deletion.deleteFileNamed('llm', { name: 'mine-mmproj.gguf', force: true }, true),
    ).toMatchObject({ removed: [{ name: 'mine-mmproj.gguf' }] });
    await expect(
      deletion.deleteFileNamed('llm', { name: 'hf/o/r/model-Q4.gguf', force: true }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(deletion.deleteFileNamed('llm', { name: 'nope' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('makeDeleteFiles — helper models', () => {
  const disk = (file: string, owned: boolean, readOnly = false) => ({
    ids: [`upscaler:${file}`],
    folder: 'upscale_models',
    file,
    root: 'E:/Models',
    readOnly,
    bytes: 9,
    sha256: owned ? SHA : undefined,
    owned,
  });
  const build = (
    queued: { id: string; folder: string }[] = [],
    disks = [disk('4x_mine.pth', true), disk('hand.pth', false), disk('desktop.pth', true, true)],
  ) => {
    const holding = makeMemoryHolding();
    const part = helperInventory(disks, queued);
    const deletion = makeDeleteFiles({
      inventory: () => Promise.resolve({ ...part, busy: new Set() }),
      holding,
      recycler: makeFakeRecycler(),
      cleanup: () => Promise.resolve(),
      profilesNaming: () => [],
      changed: () => undefined,
      timers: makeManualTimers(),
      onError: (error) => {
        throw error;
      },
    });
    return { deletion, holding };
  };

  it('holds the file the studio downloaded, takes a hand-placed one only on his act, and leaves a read-only root’s where it is', async () => {
    const { deletion, holding } = build();
    expect(await deletion.deleteModel('helper', 'upscaler:4x_mine.pth')).toMatchObject({
      removed: [{ name: '4x_mine.pth', bytes: 9 }],
    });
    expect(holding.holds.size).toBe(1);
    await expect(deletion.deleteModel('helper', 'upscaler:hand.pth')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(holding.holds.size).toBe(1);
    expect(await deletion.deleteModel('helper', 'upscaler:hand.pth', true)).toMatchObject({
      removed: [{ name: 'hand.pth' }],
    });
    for (const byLead of [false, true]) {
      await expect(
        deletion.deleteModel('helper', 'upscaler:desktop.pth', byLead),
      ).rejects.toMatchObject({ details: { reason: 'nothing-to-delete' } });
    }
    expect(holding.holds.size).toBe(2);
  });

  it('deletes the files of a model of two files but keeps the one another installed model stands on, naming that model', async () => {
    const files = [
      { ...disk('seedvr2_3b.safetensors', true), folder: 'diffusion_models' },
      { ...disk('seedvr2_7b.safetensors', true), folder: 'diffusion_models' },
      {
        ...disk('seedvr2_vae.safetensors', true),
        folder: 'vae',
        ids: ['upscaler:seedvr2_3b.safetensors', 'upscaler:seedvr2_7b.safetensors'],
      },
    ];
    const { deletion } = build([], files);
    expect(await deletion.deleteModel('helper', 'upscaler:seedvr2_3b.safetensors')).toMatchObject({
      removed: [{ name: 'seedvr2_3b.safetensors' }],
      kept: [{ name: 'seedvr2_vae.safetensors', by: ['seedvr2_7b.safetensors'], why: 'shared' }],
    });
  });

  it('refuses a file whose download is on the chain, and keeps its folder for the holding folder', async () => {
    const { deletion, holding } = build([{ id: 'upscaler:4x_mine.pth', folder: 'upscale_models' }]);
    await expect(deletion.deleteModel('helper', 'upscaler:4x_mine.pth')).rejects.toMatchObject({
      details: { reason: 'downloading' },
    });
    expect(holding.holds.size).toBe(0);
  });
});

describe('makeDeleteFiles — a file he placed by hand', () => {
  /** The microtask hops a window's end takes to settle (the fake timers fire at once, the purge then awaits the ports). */
  const settle = async (): Promise<void> => {
    for (let hop = 0; hop < 30; hop += 1) {
      await Promise.resolve();
    }
  };

  it('drops it from the catalog at once and the undo brings it back', async () => {
    const { deletion, holding, timers, recycler } = setup();
    const done = await deletion.deleteFile('lora', MINE, true);

    expect(done).toMatchObject({ removed: [{ name: 'mine.safetensors', bytes: 7 }] });
    expect([...holding.holds.values()][0]?.files).toMatchObject([{ his: true }]);
    expect(await deletion.undo(done.holdId)).toEqual({
      restored: [{ name: 'mine.safetensors', bytes: 7 }],
    });
    timers.advance(UNDO_WINDOW_MS * 2);
    await settle();
    expect(recycler.recycled).toEqual([]);
    expect(holding.deleted).toEqual([]);
  });

  it('takes a hand-placed whole model on his act only, its file held as his', async () => {
    const { deletion, holding } = setup();
    await expect(deletion.deleteModel('lora', 'mine.safetensors')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(holding.holds.size).toBe(0);

    const done = await deletion.deleteModel('lora', 'mine.safetensors', true);

    expect(done).toMatchObject({ removed: [{ name: 'mine.safetensors', bytes: 7 }] });
    expect([...holding.holds.values()][0]?.files).toMatchObject([{ his: true }]);
  });

  it('recycles his file, never purges it', async () => {
    const { deletion, holding, timers, recycler, cleaned } = setup();
    await deletion.deleteFile('lora', MINE, true);

    timers.advance(UNDO_WINDOW_MS);
    await settle();

    // moved home first, the hold ended, then the bin took it from where it lay
    expect(holding.events).toEqual(['hold', 'release', 'purge', 'recycle']);
    expect(recycler.recycled).toEqual(['E:\\Models/loras/mine.safetensors']);
    expect(holding.deleted).toEqual([]);
    expect(cleaned.flat().map((file) => file.name)).toEqual(['mine.safetensors']);
  });

  it.each(['too-big', 'off'] as const)(
    'refuses it before anything moves when the bin says %s',
    async (verdict) => {
      const { deletion, holding, recycler } = setup();
      if (verdict === 'off') {
        recycler.off = true;
      } else {
        recycler.limit = 6;
      }

      await expect(deletion.deleteFile('lora', MINE, true)).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: verdict === 'off' ? 'recycle-off' : 'recycle-too-big' },
      });
      expect(holding.events).toEqual([]);
    },
  );

  it('keeps it home when the bin refuses it at the window’s end, and tells the views', async () => {
    const errors: unknown[] = [];
    const { deletion, holding, timers, recycler, changes, cleaned } = setup(false, [], errors);
    await deletion.deleteFile('lora', MINE, true);
    recycler.off = true; // the bin was switched off inside the window

    timers.advance(UNDO_WINDOW_MS);
    await settle();

    expect(recycler.recycled).toEqual([]);
    expect(holding.deleted).toEqual([]);
    expect(holding.home).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(changes.at(-1)).toMatchObject([{ name: 'mine.safetensors' }]);
    expect(cleaned).toEqual([]);
  });
});
