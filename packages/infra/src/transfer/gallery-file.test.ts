/**
 * The gallery file's writes on real files and a real database: an export that fails or is stopped leaves no file under the name
 * chosen and no part beside it; an import whose rows name a column the studio does not have is refused before it copies a file or
 * adds a row (a column's name goes into the statement itself).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GALLERY_TABLES } from '@onart/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { systemClock } from '../clock/system-clock.ts';
import { randomIds } from '../ids/random-ids.ts';
import { MEMORY_DATABASE, openStudioDatabase } from '../sqlite/open-database.ts';
import { importGalleryFile, writeGalleryFile } from './gallery-file.ts';

import type { CollectedGallery } from './gallery-file.ts';
import type { GalleryRows, Row } from '@onart/core';

let base: string;
beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'infra-transfer-'));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const MADE = { app: '1.0.0', pc: 'STUDIO', createdAt: '2026-12-07T10:00:00.000Z' };

/** A gallery of `rows` (every other table empty) carrying `files`. */
const collected = (
  files: CollectedGallery['files'],
  rows: Partial<Record<(typeof GALLERY_TABLES)[number], Row[]>> = {},
): CollectedGallery => ({
  rows: {
    ...(Object.fromEntries(GALLERY_TABLES.map((table) => [table, []])) as unknown as GalleryRows),
    ...rows,
  },
  files,
  workspaces: [],
  skipped: 0,
});

describe('a gallery export', () => {
  it('leaves nothing under the chosen name when a file fails or the export is stopped', async () => {
    const picture = join(base, 'one.png');
    writeFileSync(picture, Buffer.alloc(64 * 1024, 7));
    const file = join(base, 'Onart-gallery.zip');
    const gone = collected([
      { entry: 'files/0.png', path: picture, bytes: 64 * 1024 },
      { entry: 'files/1.png', path: join(base, 'gone.png'), bytes: 10 },
    ]);
    await expect(
      writeGalleryFile(gone, file, MADE, {
        signal: new AbortController().signal,
        progress: () => undefined,
      }),
    ).rejects.toThrow();
    expect(readdirSync(base)).toEqual(['one.png']);

    const stop = new AbortController();
    const twice = collected([
      { entry: 'files/0.png', path: picture, bytes: 64 * 1024 },
      { entry: 'files/1.png', path: picture, bytes: 64 * 1024 },
    ]);
    await expect(
      writeGalleryFile(twice, file, MADE, {
        signal: stop.signal,
        progress: () => {
          stop.abort();
        },
      }),
    ).rejects.toThrow();
    expect(readdirSync(base)).toEqual(['one.png']);
  });
});

describe('a gallery import', () => {
  it('refuses rows that name a column the studio lacks before it copies a file or adds a row', async () => {
    const file = join(base, 'crafted.zip');
    const smuggled = "name) VALUES ('x'); --";
    await writeGalleryFile(
      collected([], {
        workspaces: [{ id: 'wsp_0000000001', name: 'Harbour', [smuggled]: 'x' }],
      }),
      file,
      MADE,
      { signal: new AbortController().signal, progress: () => undefined },
    );
    const gallery = join(base, 'gallery');
    mkdirSync(gallery);
    const database = openStudioDatabase({ file: MEMORY_DATABASE, clock: systemClock });
    try {
      const count = () =>
        (database.db.prepare('SELECT COUNT(*) AS n FROM workspaces').get() as { n: number }).n;
      const before = count();
      await expect(
        importGalleryFile({
          db: database.db,
          file,
          gallery,
          ids: randomIds,
          signal: new AbortController().signal,
          progress: () => undefined,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT', details: { reason: 'format' } });
      expect(count()).toBe(before);
      expect(readdirSync(gallery)).toEqual([]);
      expect(existsSync(`${file}.part`)).toBe(false);
    } finally {
      database.close();
    }
  });
});
