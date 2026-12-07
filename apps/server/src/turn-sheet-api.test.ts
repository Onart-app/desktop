/**
 * `turns.sheet` over a real studio on port 0 (`testing/projects-world.ts`): the contact sheet is a real PNG in the answer
 * and the studio writes nothing for it; a `cache/sheets` folder of an earlier version is removed at start. The layout and
 * the bound are core's and infra's tests.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { refusalOf } from './testing/refusal.ts';
import { generate, useProjectsWorld } from './testing/projects-world.ts';

const world = useProjectsWorld();

/** Every file under the data folder, by relative path. */
const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { recursive: true }).map(String).sort();

describe('turns.sheet', () => {
  it('answers the PNG of the turn and its size, and writes nothing under the data folder', async () => {
    const { client } = await world.start();
    const sandbox = (await client.projects.list()).find((one) => one.slug === 'sandbox');
    if (sandbox === undefined) {
      throw new Error('no sandbox project');
    }
    const frames = await generate(client, sandbox, [1, 2, 3], { oneRequest: true });
    const turnId = frames[0]?.turnId;
    if (turnId === undefined) {
      throw new Error('the stub made no frames');
    }
    const before = filesUnder(world.dataDir);

    const sheet = await client.turns.sheet({ id: turnId });
    const again = await client.turns.sheet({ frameIds: frames.map((frame) => frame.id) });

    const png = Buffer.from(sheet.png, 'base64');
    expect(png.readUInt32BE(16)).toBe(sheet.width);
    expect(png.readUInt32BE(20)).toBe(sheet.height);
    expect(sheet.frames).toBe(3);
    expect(again.png).toBe(sheet.png);
    expect(filesUnder(world.dataDir)).toEqual(before);
  });

  it('removes the sheet cache of an earlier version at start and leaves the rest of the cache', async () => {
    const old = join(world.dataDir, 'cache', 'sheets');
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, 'trn_0123456789.png'), 'x');
    const other = join(world.dataDir, 'cache', 'thumbs');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, 'keep.webp'), 'x');

    await world.start();

    expect(existsSync(old)).toBe(false);
    expect(existsSync(join(other, 'keep.webp'))).toBe(true);
  });

  it('answers NOT_FOUND for an unknown turn', async () => {
    const { client } = await world.start();
    const refusal = await refusalOf(client.turns.sheet({ id: 'trn_zzzzzzzzzz' }));
    expect(refusal.code).toBe('NOT_FOUND');
  });
});
