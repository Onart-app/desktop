import { randomBytes } from 'node:crypto';
import { mkdir, stat, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';

import { AppError } from '@onart/contracts';

import { renameRetrying } from './rename-retrying.ts';

import type { ImageResizer } from '@onart/core';
import type sharpModule from 'sharp';

/** WebP quality of a preview: sharp's default is 80; written down so a change is deliberate. */
export const PREVIEW_WEBP_QUALITY = 80;

/** How a preview fits its long side: inside it, never enlarged. */
export const previewFit = (longSide: number) =>
  ({ width: longSide, height: longSide, fit: 'inside', withoutEnlargement: true }) as const;

type Sharp = typeof sharpModule;

let loaded: Promise<Sharp> | undefined;

/**
 * Above how many decoded bytes libvips decodes to a temp file (its default is 100 MB) instead of memory: more than any picture
 * sharp's pixel limit lets in. A `vips-*.v` in the OS temp folder holds the raw pixels, which a picture of the anonymous session
 * must never have on disk; a 48 MP photo is 144 MB.
 */
const DECODE_IN_MEMORY_UP_TO = '64g';

/**
 * Loads sharp on first use, not at import: `@onart/infra` is also imported by the launcher,
 * which never encodes. libvips reads its threshold once, so it is set before sharp loads, and it
 * then decodes in memory only. The libvips file cache is off so a finished encode holds no handle on
 * a frame's PNG (a Windows file in use cannot be moved to `_trash/`).
 */
export const loadSharp = (): Promise<Sharp> => {
  process.env.VIPS_DISC_THRESHOLD = DECODE_IN_MEMORY_UP_TO;
  loaded ??= import('sharp').then(({ default: sharp }) => {
    sharp.cache(false);
    return sharp;
  });
  return loaded;
};

const isMissing = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR');

/** Why a picture's source file could not be read: `NOT_FOUND` (details.path) when it is gone, `INTERNAL` otherwise. */
export const sourceError = (source: string, error: unknown): AppError =>
  isMissing(error)
    ? new AppError('NOT_FOUND', `The file ${source} does not exist`, {
        details: { path: source },
        cause: error,
      })
    : new AppError('INTERNAL', `Cannot read ${source}`, {
        details: { path: source },
        cause: error,
      });

/**
 * core's `ImageResizer` over sharp (libvips, prebuilt binaries): the long side fits
 * `longSide` px (`fit: inside`, never enlarged), lossy WebP at quality 80, no metadata
 * (sharp drops it unless asked), alpha kept; the EXIF orientation is applied first (an imported phone photo). The WebP is written to a `.part` temp name next
 * to the target and renamed into place, so a reader never sees half a file.
 */
export const makeSharpResizer = (): ImageResizer => ({
  toWebp: async ({ source, target, longSide }) => {
    await stat(source).catch((error: unknown) => {
      throw sourceError(source, error);
    });
    const sharp = await loadSharp();
    const temp = `${target}.${randomBytes(4).toString('hex')}.part`;
    try {
      await mkdir(dirname(target), { recursive: true });
      await sharp(source)
        .autoOrient()
        .resize(previewFit(longSide))
        .webp({ quality: PREVIEW_WEBP_QUALITY })
        .toFile(temp);
      await renameRetrying(temp, target);
    } catch (error) {
      await unlink(temp).catch(() => undefined);
      throw new AppError(
        'INTERNAL',
        `Cannot make a preview of ${source}: ${error instanceof Error ? error.message : String(error)}`,
        { details: { path: source }, cause: error },
      );
    }
  },
});
