import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HOLD_FOLDER, makeHoldingFolder } from './holding-folder.ts';

import type { HeldFile } from '@onart/core';

let root: string;
let other: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'hold-a-'));
  other = mkdtempSync(join(tmpdir(), 'hold-b-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(other, { recursive: true, force: true });
});

const put = (base: string, path: string, content: string): string => {
  const file = join(base, ...path.split('/'));
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
  utimesSync(file, new Date(1_700_000_000_000), new Date(1_700_000_000_000));
  return file;
};

const held = (base: string, path: string, content: string): HeldFile => ({
  root: base,
  path,
  name: path,
  bytes: content.length,
  kind: 'llm',
});

const folder = () => makeHoldingFolder({ roots: () => [root, other] });

describe('the holding folder', () => {
  it('moves files aside and back byte for byte, with their time, and prunes the folders it emptied', async () => {
    const file = put(root, 'llm/hf/o/r/model.gguf', 'weights-1');
    const before = statSync(file);
    const hold = await folder().hold([held(root, 'llm/hf/o/r/model.gguf', 'weights-1')]);

    expect(existsSync(file)).toBe(false);
    expect(existsSync(join(root, 'llm'))).toBe(true); // the type folder stays
    expect(existsSync(join(root, 'llm', 'hf'))).toBe(false);
    expect(existsSync(join(root, HOLD_FOLDER, `${hold.id}.json`))).toBe(true);

    const back = await folder().undo(hold.id);
    expect(back.map((one) => one.path)).toEqual(['llm/hf/o/r/model.gguf']);
    expect(readFileSync(file, 'utf8')).toBe('weights-1');
    expect(statSync(file).mtimeMs).toBe(before.mtimeMs);
    expect(existsSync(join(root, HOLD_FOLDER))).toBe(false);
  });

  it('leaves the folder a queued download writes into, and the folders above it, when it prunes', async () => {
    put(root, 'llm/hf/o/r/model.gguf', 'weights-1');
    await folder().hold([held(root, 'llm/hf/o/r/model.gguf', 'weights-1')], ['llm/hf/o/r']);

    expect(existsSync(join(root, 'llm', 'hf', 'o', 'r'))).toBe(true);
  });

  it('holds files of two roots under one id', async () => {
    put(root, 'loras/a.safetensors', 'a');
    put(other, 'loras/b.safetensors', 'b');
    const hold = await folder().hold([
      held(root, 'loras/a.safetensors', 'a'),
      held(other, 'loras/b.safetensors', 'b'),
    ]);
    expect((await folder().undo(hold.id)).map((one) => one.path).sort()).toEqual([
      'loras/a.safetensors',
      'loras/b.safetensors',
    ]);
  });

  it('refuses an undo whose path is taken, and moves nothing', async () => {
    put(root, 'loras/a.safetensors', 'a');
    put(root, 'loras/b.safetensors', 'b');
    const hold = await folder().hold([
      held(root, 'loras/a.safetensors', 'a'),
      held(root, 'loras/b.safetensors', 'b'),
    ]);
    put(root, 'loras/b.safetensors', 'someone else');
    await expect(folder().undo(hold.id)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'occupied' },
    });
    expect(existsSync(join(root, 'loras', 'a.safetensors'))).toBe(false);
    expect(readFileSync(join(root, 'loras', 'b.safetensors'), 'utf8')).toBe('someone else');
  });

  it('is all or none: a file that cannot be moved puts the others back', async () => {
    const a = put(root, 'loras/a.safetensors', 'a');
    await expect(
      folder().hold([
        held(root, 'loras/a.safetensors', 'a'),
        held(root, 'loras/missing.safetensors', 'x'),
      ]),
    ).rejects.toBeDefined();
    expect(readFileSync(a, 'utf8')).toBe('a');
    expect(existsSync(join(root, HOLD_FOLDER))).toBe(false);
  });

  it('refuses a root it does not write and a path that climbs out', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'hold-c-'));
    try {
      put(outside, 'loras/a.safetensors', 'a');
      await expect(
        folder().hold([held(outside, 'loras/a.safetensors', 'a')]),
      ).rejects.toBeDefined();
      put(root, 'loras/a.safetensors', 'a');
      await expect(folder().hold([held(root, '../x/a.safetensors', 'a')])).rejects.toBeDefined();
      expect(existsSync(join(outside, 'loras', 'a.safetensors'))).toBe(true);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('purges one hold for good and answers what it held; an unknown hold is nothing', async () => {
    put(root, 'loras/a.safetensors', 'a');
    const hold = await folder().hold([held(root, 'loras/a.safetensors', 'a')]);
    expect((await folder().purge(hold.id))?.files.map((one) => one.path)).toEqual([
      'loras/a.safetensors',
    ]);
    expect(existsSync(join(root, HOLD_FOLDER))).toBe(false);
    expect(await folder().purge(hold.id)).toBeUndefined();
    await expect(folder().undo(hold.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('purges every hold at start, an orphan folder too, and leaves foreign names alone', async () => {
    put(root, 'loras/a.safetensors', 'a');
    put(other, 'loras/b.safetensors', 'b');
    await folder().hold([held(root, 'loras/a.safetensors', 'a')]);
    await folder().hold([held(other, 'loras/b.safetensors', 'b')]);
    put(root, `${HOLD_FOLDER}/hold_00000000000000ff/loras/x.safetensors`, 'orphan');
    put(root, `${HOLD_FOLDER}/not-a-hold/keep.txt`, 'mine');
    const f = folder();
    const records = await f.purgeHolds(f.heldIds());
    expect(records.flatMap((one) => one.files.map((file) => file.path)).sort()).toEqual([
      'loras/a.safetensors',
      'loras/b.safetensors',
    ]);
    expect(readdirSync(join(root, HOLD_FOLDER))).toEqual(['not-a-hold']);
    expect(existsSync(join(other, HOLD_FOLDER))).toBe(false);
  });

  it('puts back the files an undo already restored when a later one fails, and the undo can be tried again', async () => {
    put(root, 'loras/a.safetensors', 'a');
    put(root, 'loras/sub/b.safetensors', 'b');
    put(root, 'loras/c.safetensors', 'c');
    const hold = await folder().hold([
      held(root, 'loras/a.safetensors', 'a'),
      held(root, 'loras/sub/b.safetensors', 'b'),
      held(root, 'loras/c.safetensors', 'c'),
    ]);
    // a file stands where the folder `sub` must be made: the second move cannot go
    writeFileSync(join(root, 'loras', 'sub'), 'in the way');

    await expect(folder().undo(hold.id)).rejects.toBeDefined();

    expect(existsSync(join(root, 'loras', 'a.safetensors'))).toBe(false);
    expect(existsSync(join(root, 'loras', 'c.safetensors'))).toBe(false);
    for (const name of ['loras/a.safetensors', 'loras/sub/b.safetensors', 'loras/c.safetensors']) {
      expect(existsSync(join(root, HOLD_FOLDER, hold.id, ...name.split('/')))).toBe(true);
    }

    rmSync(join(root, 'loras', 'sub'));
    expect((await folder().undo(hold.id)).map((one) => one.path)).toHaveLength(3);
    expect(readFileSync(join(root, 'loras', 'sub', 'b.safetensors'), 'utf8')).toBe('b');
    expect(existsSync(join(root, HOLD_FOLDER))).toBe(false);
  });

  it('never deletes a stuck hold at start: its file goes home when its place is free, and stays held when it is not', async () => {
    const id = 'hold_00000000000000aa';
    const file = held(root, 'loras/a.safetensors', 'a');
    put(root, `${HOLD_FOLDER}/${id}/loras/a.safetensors`, 'a');
    writeFileSync(
      join(root, HOLD_FOLDER, `${id}.json`),
      JSON.stringify({ id, at: 1, files: [file], stuck: true }),
    );
    put(root, 'loras/a.safetensors', 'someone else'); // the place is taken again

    const f = folder();
    expect(f.heldIds()).toEqual([id]);
    expect(await f.purgeHolds(f.heldIds())).toEqual([]);
    expect(readFileSync(join(root, HOLD_FOLDER, id, 'loras', 'a.safetensors'), 'utf8')).toBe('a');
    expect(readFileSync(join(root, 'loras', 'a.safetensors'), 'utf8')).toBe('someone else');
    expect(JSON.parse(readFileSync(join(root, HOLD_FOLDER, `${id}.json`), 'utf8'))).toMatchObject({
      stuck: true,
      files: [{ path: 'loras/a.safetensors' }],
    });

    rmSync(join(root, 'loras', 'a.safetensors')); // the place is free: the next start moves it home
    expect(await f.purgeHolds(f.heldIds())).toEqual([]);
    expect(readFileSync(join(root, 'loras', 'a.safetensors'), 'utf8')).toBe('a');
    expect(existsSync(join(root, HOLD_FOLDER))).toBe(false);
  });

  it('moves his file home at the end of the window and never deletes it, while the studio’s own file goes', async () => {
    const mine = put(root, 'diffusion_models/mine.safetensors', 'his weights');
    put(root, 'vae/ours.safetensors', 'ours');
    const f = folder();
    const hold = await f.hold([
      { ...held(root, 'diffusion_models/mine.safetensors', 'his weights'), his: true },
      held(root, 'vae/ours.safetensors', 'ours'),
    ]);
    expect(existsSync(mine)).toBe(false);

    const home = await f.release(hold.id);

    expect(home.map((one) => one.path)).toEqual(['diffusion_models/mine.safetensors']);
    expect(readFileSync(mine, 'utf8')).toBe('his weights');
    const deleted = await f.purge(hold.id);
    expect(deleted?.files.map((one) => one.path)).toEqual(['vae/ours.safetensors']);
    expect(readFileSync(mine, 'utf8')).toBe('his weights');
    expect(existsSync(join(root, HOLD_FOLDER))).toBe(false);
  });

  it('deletes his confirmed file at the window’s end only when the caller names it, and never at a start', async () => {
    const big = put(root, 'diffusion_models/big.safetensors', 'big weights');
    const kept = put(root, 'diffusion_models/kept.safetensors', 'kept weights');
    const f = folder();
    const hold = await f.hold([
      {
        ...held(root, 'diffusion_models/big.safetensors', 'big weights'),
        his: true,
        forGood: true,
      },
      { ...held(root, 'diffusion_models/kept.safetensors', 'kept weights'), his: true },
    ]);
    const named = [{ root, path: 'diffusion_models/big.safetensors' }];

    // `forGood` is in the record, and the file stays in the hold for the purge while the caller names it
    expect(
      JSON.parse(readFileSync(join(root, HOLD_FOLDER, `${hold.id}.json`), 'utf8')),
    ).toMatchObject({
      files: [{ forGood: true }, {}],
    });
    expect((await f.release(hold.id, named)).map((one) => one.path)).toEqual([
      'diffusion_models/kept.safetensors',
    ]);
    const deleted = await f.purge(hold.id, named);

    expect(deleted?.files.map((one) => one.path)).toEqual(['diffusion_models/big.safetensors']);
    expect(existsSync(big)).toBe(false);
    expect(readFileSync(kept, 'utf8')).toBe('kept weights');
    expect(existsSync(join(root, HOLD_FOLDER))).toBe(false);
  });

  it('moves his confirmed file home when the window’s end names nothing, and at a start', async () => {
    const first = put(root, 'diffusion_models/a.safetensors', 'a');
    const second = put(root, 'diffusion_models/b.safetensors', 'b');
    const f = folder();
    const ended = await f.hold([
      { ...held(root, 'diffusion_models/a.safetensors', 'a'), his: true, forGood: true },
    ]);
    await f.hold([
      { ...held(root, 'diffusion_models/b.safetensors', 'b'), his: true, forGood: true },
    ]);

    // the bin could hold it at the window's end: the caller names nothing, so it goes home
    expect(await f.purge(ended.id, [])).toBeUndefined();
    expect(readFileSync(first, 'utf8')).toBe('a');
    // a start names nothing either
    expect(await f.purgeHolds(f.heldIds())).toEqual([]);
    expect(readFileSync(second, 'utf8')).toBe('b');
    expect(existsSync(join(root, HOLD_FOLDER))).toBe(false);
  });

  it('brings his held file home at the start, whether the crash came after the rename or before it', async () => {
    const renamed = put(root, 'diffusion_models/a.safetensors', 'a');
    const recorded = put(root, 'diffusion_models/b.safetensors', 'b');
    const f = folder();
    await f.hold([{ ...held(root, 'diffusion_models/a.safetensors', 'a'), his: true }]);
    // a second hold the studio died inside: its record was written, its file never moved
    const id = 'hold_00000000000000bb';
    writeFileSync(
      join(root, HOLD_FOLDER, `${id}.json`),
      JSON.stringify({
        id,
        at: 1,
        files: [{ ...held(root, 'diffusion_models/b.safetensors', 'b'), his: true }],
      }),
    );

    const ended = await f.purgeHolds(f.heldIds());

    expect(ended).toEqual([]);
    expect(readFileSync(renamed, 'utf8')).toBe('a');
    expect(readFileSync(recorded, 'utf8')).toBe('b');
    expect(existsSync(join(root, HOLD_FOLDER))).toBe(false);
  });

  it('lists the holds there are now, so a hold made later is not among those a start purges', async () => {
    put(root, 'loras/a.safetensors', 'a');
    put(root, 'loras/b.safetensors', 'b');
    const f = folder();
    const first = await f.hold([held(root, 'loras/a.safetensors', 'a')]);
    const atStart = f.heldIds();
    const later = await f.hold([held(root, 'loras/b.safetensors', 'b')]);

    await f.purgeHolds(atStart);

    expect(atStart).toEqual([first.id]);
    expect(readdirSync(join(root, HOLD_FOLDER))).toEqual([later.id, `${later.id}.json`].sort());
  });
});
