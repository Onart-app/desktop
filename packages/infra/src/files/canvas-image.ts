import { AppError } from '@onart/contracts';

import { loadSharp } from './sharp-resizer.ts';

import type { FrameFiles } from '@onart/core';

/** The PNG bytes of a sharp buffer. */
const bytesOf = (buffer: Buffer): Uint8Array =>
  new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);

/** A channel's value for a fully opaque pixel. */
const OPAQUE = 255;

/**
 * `FrameFiles.resampleBytes`: scales a picture to `size` with sharp's lanczos3 and encodes it as a PNG (alpha kept). The EXIF
 * orientation is applied first, as `inspect` measures the picture, and the size is exact (the aspect is not kept: the caller's size
 * is the picture's scaled size).
 */
export const resampleBytes: FrameFiles['resampleBytes'] = async (bytes, size) => {
  const sharp = await loadSharp();
  try {
    const scaled = await sharp(bytes, { failOn: 'error' })
      .rotate()
      .resize({ width: size.width, height: size.height, fit: 'fill', kernel: 'lanczos3' })
      .png()
      .toBuffer();
    return bytesOf(scaled);
  } catch (error) {
    throw new AppError('INVALID_INPUT', 'The picture cannot be scaled to the size asked', {
      details: { size },
      cause: error,
    });
  }
};

/**
 * `FrameFiles.growBytes`: cuts `visible` out of the picture and adds `margins` around it by copying the edge pixels outward. A
 * picture with an alpha channel keeps it where the picture is; the margins are made opaque, so a model draws over colour, not over
 * a hole.
 */
export const growBytes: FrameFiles['growBytes'] = async (bytes, { visible, margins }) => {
  const sharp = await loadSharp();
  try {
    const { hasAlpha } = await sharp(bytes, { failOn: 'error' }).metadata();
    const canvas = sharp(bytes, { failOn: 'error' })
      .rotate()
      .extract(visible)
      .extend({ ...margins, extendWith: 'copy' });
    if (!hasAlpha) {
      return bytesOf(await canvas.png().toBuffer());
    }
    const { data, info } = await canvas.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const inside = {
      left: margins.left,
      top: margins.top,
      right: margins.left + visible.width,
      bottom: margins.top + visible.height,
    };
    for (let y = 0; y < info.height; y += 1) {
      const rowInside = y >= inside.top && y < inside.bottom;
      for (let x = 0; x < info.width; x += 1) {
        if (!rowInside || x < inside.left || x >= inside.right) {
          data[(y * info.width + x) * info.channels + info.channels - 1] = OPAQUE;
        }
      }
    }
    const grown = await sharp(data, {
      raw: { width: info.width, height: info.height, channels: info.channels },
    })
      .png()
      .toBuffer();
    return bytesOf(grown);
  } catch (error) {
    throw new AppError('INVALID_INPUT', 'The picture cannot be grown to the canvas asked', {
      details: { visible, margins },
      cause: error,
    });
  }
};

/**
 * `FrameFiles.maskBytes`: a black picture of `size` with `keep` left black and everything else white, as an RGB PNG: the plain
 * white mask is the edit kind in every channel.
 */
export const maskBytes: FrameFiles['maskBytes'] = async (size, keep) => {
  const sharp = await loadSharp();
  const channels = 3;
  const data = Buffer.alloc(size.width * size.height * channels, OPAQUE);
  const right = Math.min(size.width, keep.left + keep.width);
  const bottom = Math.min(size.height, keep.top + keep.height);
  for (let y = Math.max(0, keep.top); y < bottom; y += 1) {
    const from = (y * size.width + Math.max(0, keep.left)) * channels;
    const to = (y * size.width + right) * channels;
    if (to > from) {
      data.fill(0, from, to);
    }
  }
  const mask = await sharp(data, { raw: { width: size.width, height: size.height, channels } })
    .png()
    .toBuffer();
  return bytesOf(mask);
};
