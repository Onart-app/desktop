import { readFile } from 'node:fs/promises';

import { AppError } from '@onart/contracts';

import { loadSharp, PREVIEW_WEBP_QUALITY, previewFit, sourceError } from './sharp-resizer.ts';

import type { ImageTranscoder } from '@onart/core';

/** JPEG quality of «Зберегти як…»; written down so a change is deliberate. */
const JPEG_QUALITY = 92;
/** WebP quality of «Зберегти як…» (a preview has its own, `PREVIEW_WEBP_QUALITY`). */
const WEBP_QUALITY = 90;

/** The file's bytes; `NOT_FOUND` (details.path) when it is gone, `INTERNAL` when it cannot be read. */
export const readSource = async (source: string): Promise<Buffer> =>
  readFile(source).catch((error: unknown) => {
    throw sourceError(source, error);
  });

/**
 * core's `ImageTranscoder` over node:fs and sharp: JPEG at quality 92 (alpha flattened onto
 * white: JPEG has none), WebP at quality 90 (alpha kept), PNG (alpha kept; an imported JPEG or WebP for the
 * clipboard), no metadata carried over. The EXIF orientation is applied first, so the result is upright. The source is a
 * file or the picture's bytes (a session picture, never written plain); with `longSide` the picture is first fitted inside
 * that many pixels (never enlarged) and encoded as a preview is, which is how a session frame's preview is made.
 */
export const makeImageTranscoder = (): ImageTranscoder => ({
  read: readSource,
  transcode: async ({ source, format, longSide }) => {
    const input = typeof source === 'string' ? await readSource(source) : source;
    const sharp = await loadSharp();
    try {
      const oriented = sharp(input).autoOrient();
      const image = longSide === undefined ? oriented : oriented.resize(previewFit(longSide));
      if (format === 'png') {
        return await image.png().toBuffer();
      }
      return format === 'jpeg'
        ? await image.flatten({ background: '#ffffff' }).jpeg({ quality: JPEG_QUALITY }).toBuffer()
        : await image
            .webp({ quality: longSide === undefined ? WEBP_QUALITY : PREVIEW_WEBP_QUALITY })
            .toBuffer();
    } catch (error) {
      throw new AppError(
        'INTERNAL',
        `Cannot encode ${typeof source === 'string' ? source : 'the picture'} as ${format}: ${error instanceof Error ? error.message : String(error)}`,
        { ...(typeof source === 'string' ? { details: { path: source } } : {}), cause: error },
      );
    }
  },
});
