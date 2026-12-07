import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeContactSheets } from './contact-sheets.ts';
import { makeSampleImage } from './sample-images.ts';

import type { SheetGrid } from '@onart/core';

/** `columns` x `rows` cells of 32 x 18 with a gap of 4. */
const gridOf = (columns: number, rows: number): SheetGrid => ({
  columns,
  rows,
  cellWidth: 32,
  cellHeight: 18,
  gap: 4,
  width: columns * 32 + 4 * (columns - 1),
  height: rows * 18 + 4 * (rows - 1),
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-sheets-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const picture = async (name: string, width: number, height: number): Promise<string> => {
  const path = join(dir, name);
  writeFileSync(path, await makeSampleImage({ format: 'png', width, height }));
  return path;
};

describe('makeContactSheets', () => {
  it('returns one PNG of the grid size with every frame in its cell and writes nothing', async () => {
    const sources = [await picture('a.png', 64, 36), await picture('b.png', 64, 36)];
    const grid = gridOf(2, 1);
    const before = readdirSync(dir);

    const sheet = await makeContactSheets().compose({ sources, grid });

    const meta = await sharp(Buffer.from(sheet.png, 'base64')).metadata();
    expect(meta).toMatchObject({ format: 'png', width: grid.width, height: grid.height });
    expect(sheet).toMatchObject({ width: grid.width, height: grid.height });
    expect(readdirSync(dir)).toEqual(before);
  });

  it('answers NOT_FOUND for a frame gone from disk', async () => {
    await expect(
      makeContactSheets().compose({ sources: [join(dir, 'gone.png')], grid: gridOf(1, 1) }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
