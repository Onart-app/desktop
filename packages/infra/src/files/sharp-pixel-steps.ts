import { AppError } from '@onart/contracts';

import { loadSharp } from './sharp-resizer.ts';

import type { Ground } from '@onart/contracts';
import type { PixelSteps } from '@onart/core';
import type { Sharp } from 'sharp';

/**
 * The lowest value of each of R, G and B at which a pixel counts as the near-white ground `whiten` makes pure white.
 * A model paints a «white» ground at 240–254 (latent noise, a faint vignette, JPEG-like ringing), so nothing below
 * ~240 is a ground; the line stays above it because a white object's own shading and highlights (a washing machine's
 * flank, a glossy icon) sit at 220–235 and must keep their form. A pixel under it is left exactly as it was.
 */
export const NEAR_WHITE_MIN = 240;

/** The long side the picture is scaled to before its edge is read: the edge's share is the same at any size, and the read stays cheap. */
const GROUND_SIDE = 64;

/** The share of the picture's outer ring of pixels that must be near white for the ground to be `white`. */
const GROUND_WHITE_SHARE = 0.5;

/** The build tag of the steps, the sidecar's `engineVersion` of a frame they made. */
const STEPS_VERSION = 'sharp';

/** Whether the pixel at byte `at` of an RGB buffer is near white. */
const isNearWhite = (rgb: Uint8Array, at: number): boolean =>
  (rgb[at] ?? 0) >= NEAR_WHITE_MIN &&
  (rgb[at + 1] ?? 0) >= NEAR_WHITE_MIN &&
  (rgb[at + 2] ?? 0) >= NEAR_WHITE_MIN;

/** Sets every pixel whose three colour channels are all at least `NEAR_WHITE_MIN` to 255, in place (RGB, 3 bytes a pixel). */
const whitenRgb = (rgb: Uint8Array): void => {
  for (let at = 0; at + 2 < rgb.length; at += 3) {
    if (isNearWhite(rgb, at)) {
      rgb[at] = 255;
      rgb[at + 1] = 255;
      rgb[at + 2] = 255;
    }
  }
};

/** The ground of an RGB picture: `white` when at least `GROUND_WHITE_SHARE` of its outer ring of pixels is near white. */
const groundOfRgb = (rgb: Uint8Array, width: number, height: number): Ground => {
  let ring = 0;
  let white = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (y === 0 || y === height - 1 || x === 0 || x === width - 1) {
        ring += 1;
        white += isNearWhite(rgb, (y * width + x) * 3) ? 1 : 0;
      }
    }
  }
  return ring > 0 && white / ring >= GROUND_WHITE_SHARE ? 'white' : 'other';
};

/**
 * The ground of an open picture: the picture oriented, scaled to a 64 px long side and flattened on white (a cut-out's
 * clear edge is white too), then its outer ring read for near-white pixels. Reads from a clone, so `image` stays usable.
 */
export const pictureGround = async (image: Sharp): Promise<Ground> => {
  const { data, info } = await image
    .clone()
    .autoOrient()
    .resize({ width: GROUND_SIDE, height: GROUND_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return groundOfRgb(data, info.width, info.height);
};

/**
 * core's `PixelSteps` over sharp (CPU, no engine). `whiten` applies the EXIF orientation, flattens any alpha onto
 * white (a cut-out's clear ground is white too), turns every near-white pixel (`NEAR_WHITE_MIN`) into `#FFFFFF` and
 * encodes an opaque 8-bit sRGB PNG of the oriented size; `ground` reads the picture's edge (`pictureGround`). Nothing is written to
 * disk: a session picture never touches it.
 */
export const makeSharpPixelSteps = (): PixelSteps => ({
  version: STEPS_VERSION,
  ground: async (source) => {
    const sharp = await loadSharp();
    try {
      return await pictureGround(sharp(source));
    } catch (error) {
      throw new AppError(
        'INTERNAL',
        `Cannot read the picture's ground: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  },
  whiten: async (source) => {
    const sharp = await loadSharp();
    try {
      const { data, info } = await sharp(source)
        .autoOrient()
        .flatten({ background: '#ffffff' })
        .toColourspace('srgb')
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      whitenRgb(data);
      return await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
        .png()
        .toBuffer();
    } catch (error) {
      throw new AppError(
        'INTERNAL',
        `Cannot whiten the picture: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  },
});
