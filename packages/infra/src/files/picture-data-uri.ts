import { AppError } from '@onart/contracts';

import { drawAreaOutline, outlineWidthOf } from './area-outline.ts';
import { readSource } from './image-transcoder.ts';
import { loadSharp } from './sharp-resizer.ts';

import type { DetailBounds } from '@onart/contracts';
import type { Sharp } from 'sharp';

/** JPEG quality of the picture a vision model reads: its detail matters, the file's size less (it is base64 in a request). */
const JPEG_QUALITY = 85;

/**
 * `image` (already shrunk and flattened) with the area's contour drawn in red: `area` is the mask file (a PNG, red = the area),
 * scaled to the picture's size without smoothing, so the line follows the painted edge. The outline exists in this picture only.
 */
const withOutline = async (
  image: Sharp,
  area: Uint8Array,
  sharp: Awaited<ReturnType<typeof loadSharp>>,
): Promise<Sharp> => {
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const red = await sharp(area)
    .resize({ width: info.width, height: info.height, fit: 'fill', kernel: 'nearest' })
    .toColourspace('srgb')
    .removeAlpha()
    .extractChannel(0)
    .raw()
    .toBuffer();
  drawAreaOutline(data, red, {
    width: info.width,
    height: info.height,
    lineWidth: outlineWidthOf(info.width, info.height),
  });
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } });
};

/**
 * The picture in `source` as a `data:image/jpeg;base64,...` URI for a vision model: the long side
 * fits `longSide` px (never enlarged), upright (EXIF orientation applied: an imported phone photo), alpha flattened onto white, JPEG at quality 85, no metadata. JPEG and
 * not WebP: llama.cpp reads images with stb_image, which has no WebP.
 * `source` is a file's path or the picture's bytes (a session picture, opened in memory and never written plain). With `area` (the bytes
 * of a mask file) the area's contour is drawn on it in red, a marker line for the helper alone. With `crop` (a rectangle in the picture's
 * own pixels) only that rectangle is taken, before it is shrunk; a crop and an `area` are never combined (the outline is drawn on a
 * whole picture).
 * @throws {AppError} `NOT_FOUND` (details.path) when a `source` path is gone, `INTERNAL` when it cannot be read or decoded, or the
 * crop reaches outside the picture.
 */
export const readPictureDataUri = async (
  source: string | Uint8Array,
  longSide: number,
  area?: Uint8Array,
  crop?: DetailBounds,
): Promise<string> => {
  const input = typeof source === 'string' ? await readSource(source) : source;
  const sharp = await loadSharp();
  try {
    const upright = sharp(input).autoOrient();
    const flat = (
      crop === undefined
        ? upright
        : upright.extract({ left: crop.x, top: crop.y, width: crop.width, height: crop.height })
    )
      .resize({ width: longSide, height: longSide, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' });
    const jpeg = await (area === undefined ? flat : await withOutline(flat, area, sharp))
      .jpeg({
        quality: JPEG_QUALITY,
        ...(area === undefined ? {} : { chromaSubsampling: '4:4:4' }),
      })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  } catch (error) {
    throw new AppError(
      'INTERNAL',
      `Cannot read ${typeof source === 'string' ? source : 'the picture'} as a picture: ${error instanceof Error ? error.message : String(error)}`,
      { ...(typeof source === 'string' ? { details: { path: source } } : {}), cause: error },
    );
  }
};
