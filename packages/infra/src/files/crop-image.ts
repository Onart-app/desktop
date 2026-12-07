import { AppError } from '@onart/contracts';

import { loadSharp } from './sharp-resizer.ts';

import type { FrameFiles } from '@onart/core';

/**
 * `FrameFiles.cropBytes`: cuts `box` out of a picture with sharp and encodes it as a PNG (alpha kept). The box is in the pixels as
 * the picture is drawn: a picture with an EXIF orientation (a phone's photo, an imported frame) is turned upright first, as
 * `inspect` measures it; an engine's picture has none, so nothing turns.
 */
export const cropBytes: FrameFiles['cropBytes'] = async (bytes, box) => {
  const sharp = await loadSharp();
  try {
    const cut = await sharp(bytes, { failOn: 'error' })
      .rotate()
      .extract({ left: box.left, top: box.top, width: box.width, height: box.height })
      .png()
      .toBuffer();
    return new Uint8Array(cut.buffer, cut.byteOffset, cut.byteLength);
  } catch (error) {
    throw new AppError('INVALID_INPUT', 'The picture cannot be cut to the box asked', {
      details: { box },
      cause: error,
    });
  }
};
