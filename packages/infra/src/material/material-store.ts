import { readdir, readFile, stat, unlink, utimes } from 'node:fs/promises';
import { join } from 'node:path';

import { MaterialIconNameSchema, MaterialIconSchema } from '@onart/contracts';
import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';

import type { KeptMaterialList, MaterialStore } from '@onart/core';

/** How many glyphs no workspace wears the cache keeps (the newest used); a glyph a workspace wears is never trimmed. */
const MATERIAL_GLYPH_ROOM = 500;

/** The kept list's file: when it was fetched, and the icons. */
const KeptSchema = z.object({ at: z.number(), icons: z.array(MaterialIconSchema) });

/** The extension of a kept glyph's document. */
const EXTENSION = '.svg';

/** A kept glyph on disk, as the trim sees it. */
interface Kept {
  readonly name: string;
  readonly path: string;
  readonly usedAt: number;
}

/** The kept glyphs of `dir`, a `.part` temp file left out; a missing folder is empty. */
async function keptGlyphs(dir: string): Promise<Kept[]> {
  const files = await readdir(dir).catch(() => [] as string[]);
  const found = await Promise.all(
    files
      .filter((file) => file.endsWith(EXTENSION))
      .map(async (file) => {
        const path = join(dir, file);
        const info = await stat(path).catch(() => undefined);
        return info === undefined
          ? undefined
          : { name: file.slice(0, -EXTENSION.length), path, usedAt: info.mtimeMs };
      }),
  );
  return found.filter((entry): entry is Kept => entry !== undefined);
}

/** Deletes the glyphs outside `keep` beyond the newest {@link MATERIAL_GLYPH_ROOM}; one that cannot be deleted (locked) is skipped. */
async function trimGlyphs(dir: string, keep: ReadonlySet<string>, room: number): Promise<void> {
  const loose = (await keptGlyphs(dir))
    .filter((glyph) => !keep.has(glyph.name))
    .sort((a, b) => b.usedAt - a.usedAt);
  await Promise.all(loose.slice(room).map((glyph) => unlink(glyph.path).catch(() => undefined)));
}

/**
 * core's `MaterialStore` over `<dir>` (`<data>/cache/material`): `list.json` is Google's list with the time it was fetched, and
 * `glyphs/<name>.svg` is each glyph's document. A name that is no Material name never becomes a path. Every write goes through a
 * `.part` file and a rename; after each glyph written the glyphs outside `keep` are trimmed to the newest {@link MATERIAL_GLYPH_ROOM} by
 * use (a read counts as one), one trim at a time. `room` is that count (production keeps the default; a test sets it small). A file that cannot be read or does not parse reads as missing.
 */
export function makeMaterialFiles(dir: string, room: number = MATERIAL_GLYPH_ROOM): MaterialStore {
  const glyphs = join(dir, 'glyphs');
  const listFile = join(dir, 'list.json');
  let trimming: Promise<unknown> = Promise.resolve();
  const glyphPath = (name: string): string | undefined =>
    MaterialIconNameSchema.safeParse(name).success
      ? join(glyphs, `${name}${EXTENSION}`)
      : undefined;

  return {
    readList: async (): Promise<KeptMaterialList | undefined> => {
      try {
        return KeptSchema.parse(JSON.parse(await readFile(listFile, 'utf8')));
      } catch {
        // no list kept yet, or one that cannot be read: the caller fetches it again
        return undefined;
      }
    },
    writeList: (list) => writeAtomic(listFile, JSON.stringify(list)),
    readGlyph: async (name) => {
      const path = glyphPath(name);
      const svg =
        path === undefined ? undefined : await readFile(path, 'utf8').catch(() => undefined);
      if (path !== undefined && svg !== undefined) {
        const now = new Date();
        await utimes(path, now, now).catch(() => undefined);
      }
      return svg;
    },
    writeGlyph: async (name, svg, keep) => {
      const path = glyphPath(name);
      if (path === undefined) {
        return;
      }
      await writeAtomic(path, svg);
      const run = trimming.then(() => trimGlyphs(glyphs, keep, room));
      trimming = run.catch(() => undefined);
      await run.catch(() => undefined);
    },
  };
}
