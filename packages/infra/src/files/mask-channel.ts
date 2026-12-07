import { AppError, AREA_MIN } from '@onart/contracts';

import { loadSharp } from './sharp-resizer.ts';

import type { AreaChannel } from '@onart/contracts';

/** One colour channel of a mask picture: one byte a pixel, `width` × `height`, row by row. */
export interface MaskChannel {
  readonly width: number;
  readonly height: number;
  readonly values: Uint8Array;
}

const CHANNEL_AT: Readonly<Record<AreaChannel, number>> = { red: 0, green: 1, blue: 2 };

/**
 * The values of one channel of interleaved RGB pixels. Blue is the remove areas' only where red and green are both under
 * `AREA_MIN`, and green is the detail areas' only where blue is: a white edit file has blue and green everywhere it has red, and
 * none of it is a remove or detail area.
 */
const valuesOf = (rgb: Uint8Array, channel: AreaChannel): Uint8Array => {
  const values = new Uint8Array(rgb.length / 3);
  const at = CHANNEL_AT[channel];
  for (let pixel = 0; pixel < values.length; pixel += 1) {
    const first = pixel * 3;
    const own = rgb[first + at] ?? 0;
    const red = rgb[first] ?? 0;
    const green = rgb[first + 1] ?? 0;
    const blue = rgb[first + 2] ?? 0;
    const shadowed =
      (channel === 'blue' && Math.max(red, green) >= AREA_MIN) ||
      (channel === 'green' && blue >= AREA_MIN);
    values[pixel] = shadowed ? 0 : own;
  }
  return values;
};

/**
 * One colour channel of a mask picture (a PNG): red holds the area edit's areas, green the detail areas, blue the remove areas
 * (`AREA_CHANNELS`). The alpha is not read, and the picture is never scaled: a mask is tied to its base's own pixels.
 * @throws {AppError} `INTERNAL` when the bytes cannot be decoded as a picture.
 */
export const readMaskChannel = async (
  bytes: Uint8Array,
  channel: AreaChannel,
): Promise<MaskChannel> => {
  const sharp = await loadSharp();
  try {
    const { data, info } = await sharp(bytes)
      .autoOrient()
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      width: info.width,
      height: info.height,
      values: valuesOf(new Uint8Array(data), channel),
    };
  } catch (error) {
    throw new AppError(
      'INTERNAL',
      `Cannot read the mask as a picture: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
};
