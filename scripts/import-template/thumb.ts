/**
 * The entry's thumbnail: the template's WebP, shrunk to at most 512 px on its long side by infra's sharp resizer,
 * as base64 for `thumb.json`. MIT, like the templates (the notice ships with the package).
 */
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { makeSharpResizer } from '../../packages/infra/src/files/sharp-resizer.ts';

import type { ThumbFile } from './write.ts';

/** The long side of a shipped thumbnail. */
export const THUMB_LONG_SIDE = 512;

/** Shrinks the template's thumbnail into `scratch` and returns it as a `thumb.json` body; the scratch file is removed. */
export async function makeThumb(source: string, scratch: string): Promise<ThumbFile> {
  const target = join(scratch, 'thumb.webp');
  await makeSharpResizer().toWebp({ source, target, longSide: THUMB_LONG_SIDE });
  try {
    return { mime: 'image/webp', base64: (await readFile(target)).toString('base64') };
  } finally {
    await rm(target, { force: true });
  }
}
