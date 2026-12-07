import { describe, expect, it } from 'vitest';

import { settle } from '../../testing/index.ts';
import { ENGINE_NEW, ENGINE_OLD, NEW, OLD, world } from '../testing/move-world.ts';

const MOVE = { kind: 'root', to: 'F:\\Studio' } as const;

describe('folders.move: the Onart folder', () => {
  it('carries the models, then the engine, switches both once both are filled, and clears each old place', async () => {
    const t = world();
    const first = await t.folders.move(MOVE);
    expect(first).toMatchObject({ state: 'moving', kind: 'root', from: 'E:\\Studio', files: 3 });
    await settle();

    expect(t.folders.status()).toMatchObject({ state: 'done', kind: 'root', stayed: 2 });
    expect(t.files.read(`${NEW}\\checkpoints\\a.safetensors`)).toBe('weights-a');
    expect(t.files.read(`${OLD}\\readme.txt`)).toBeUndefined();
    expect([t.state.models, t.state.engine]).toEqual([NEW, ENGINE_NEW]);
    expect(t.calls).toEqual([
      'hold',
      'hold',
      `rebuild ${ENGINE_NEW}`,
      'switch both',
      `clear ${ENGINE_OLD}`,
      'release',
      'release',
    ]);
    expect(t.journal.entry).toBeUndefined();
  });

  it('tells what a move would carry while ComfyUI is not installed: the models alone, never an unknown', async () => {
    const t = world();
    const withEngine = await t.folders.room({ kind: 'root', to: 'F:\\Studio' });
    t.state.engineHeld = false;
    const without = await t.folders.room({ kind: 'root', to: 'F:\\Studio' });
    expect(without.bytes).not.toBeNull();
    expect((withEngine.bytes ?? 0) - (without.bytes ?? 0)).toBeGreaterThan(0);
  });

  it('a stop while the engine is rebuilt leaves both in the old folders, in use, with every old file', async () => {
    const t = world();
    t.state.onRebuild = () => {
      t.folders.cancel();
    };
    await t.folders.move(MOVE);
    await settle();

    expect(t.folders.status()).toMatchObject({ state: 'failed', cause: 'cancelled' });
    expect([t.state.models, t.state.engine]).toEqual([OLD, ENGINE_OLD]);
    expect(t.calls).not.toContain('switch');
    expect(t.files.read(`${OLD}\\readme.txt`)).toBe('notes');
    expect(t.disk.removed).toEqual([]);
  });

  it('leaves both in the old folder when their one switch is refused: never one in each folder', async () => {
    const t = world();
    t.state.engineSwitchFails = true;
    await t.folders.move(MOVE);
    await settle();

    expect(t.folders.status()).toMatchObject({ state: 'failed', cause: 'copy' });
    expect([t.state.models, t.state.engine]).toEqual([OLD, ENGINE_OLD]);
    expect(t.files.read(`${OLD}\\readme.txt`)).toBe('notes');
  });

  it('a restart after a stop between the legs or after the switch finds both kinds on one Onart folder', async () => {
    // stopped while the engine, the second leg, was rebuilt: the models were copied, nothing switched
    const before = world({
      journal: { kind: 'root', from: 'E:\\Studio', to: 'F:\\Studio', phase: 'filling' },
    });
    before.files.put(`${NEW}\\readme.txt`, 'notes');
    await before.folders.resume();
    expect([before.state.models, before.state.engine]).toEqual([OLD, ENGINE_OLD]);
    expect(before.files.read(`${OLD}\\readme.txt`)).toBe('notes');
    expect(before.journal.entry).toBeUndefined();

    // stopped once the one write switched both: the restart clears the two old places
    const after = world({
      journal: { kind: 'root', from: 'E:\\Studio', to: 'F:\\Studio', phase: 'filling' },
    });
    Object.assign(after.state, { models: NEW, engine: ENGINE_NEW });
    after.files.put(`${NEW}\\readme.txt`, 'notes');
    await after.folders.resume();
    expect(after.files.read(`${OLD}\\readme.txt`)).toBeUndefined();
    expect(after.calls).toContain(`clear ${ENGINE_OLD}`);
    expect(after.journal.entry).toBeUndefined();
  });

  it('refuses an Onart folder another copy of Onart uses, before anything is held or copied', async () => {
    const t = world();
    t.state.sharedBy = 'E:\\Studio-dev';
    await expect(t.folders.move(MOVE)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'shared', by: 'E:\\Studio-dev' },
    });
    expect(t.calls).toEqual([]);
    expect(t.files.written).toEqual([]);
    expect(t.folders.status()).toEqual({ state: 'idle' });
  });

  it('refuses an Onart folder that holds a folder of another program, and a new one inside it, before anything is held', async () => {
    const t = world();
    t.state.notOwned = "another program's folder";
    await expect(t.folders.move(MOVE)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'not-owned' },
    });
    expect(t.calls).toEqual([]);
    expect(t.files.written).toEqual([]);
    await expect(t.folders.move({ ...MOVE, to: 'E:\\Studio\\inside' })).rejects.toMatchObject({
      details: { key: 'to', reason: 'inside', what: 'root' },
    });
  });
});
