import { loadSharp } from './sharp-resizer.ts';

/** What `makeSampleImage` draws. */
export interface SampleImageOptions {
  readonly format: 'png' | 'jpeg' | 'webp' | 'tiff' | 'gif' | 'avif';
  /** The stored pixel size; 32 × 24 by default. */
  readonly width?: number;
  readonly height?: number;
  /** An alpha channel (not for JPEG). */
  readonly alpha?: boolean;
  /** EXIF orientation 1..8: 6 or 8 make a viewer draw the picture `height × width`. */
  readonly orientation?: number;
  /** Different seeds make different bytes of the same size. */
  readonly seed?: number;
}

/**
 * A small real picture for tests (never product code): a flat colour of the seed, in the format asked,
 * with the alpha channel and EXIF orientation when asked.
 */
export const makeSampleImage = async (options: SampleImageOptions): Promise<Buffer> => {
  const { format, width = 32, height = 24, alpha = false, orientation, seed = 0 } = options;
  const sharp = await loadSharp();
  const base = sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: { r: seed % 256, g: (seed * 7) % 256, b: (seed * 13) % 256, alpha: 0.5 },
    },
  });
  const tagged = orientation === undefined ? base : base.withMetadata({ orientation });
  const encoders = {
    png: () => tagged.png(),
    jpeg: () => tagged.jpeg(),
    webp: () => tagged.webp(),
    tiff: () => tagged.tiff(),
    gif: () => tagged.gif(),
    avif: () => tagged.avif(),
  };
  return encoders[format]().toBuffer();
};

/** An animated GIF of `frames` frames (refused as `format`). */
export const makeAnimatedGif = async (frames = 2, width = 16, height = 16): Promise<Buffer> => {
  const sharp = await loadSharp();
  const raw = Buffer.alloc(width * height * frames * 3);
  raw.forEach((_, index) => {
    raw[index] = Math.floor(index / (width * height * 3)) * 100;
  });
  return sharp(raw, {
    raw: { width, height: height * frames, channels: 3, pageHeight: height },
  })
    .gif()
    .toBuffer();
};

/** An animated WebP of `frames` frames (refused as `format`); made through an animated GIF, which sharp can write. */
export const makeAnimatedWebp = async (frames = 2, width = 16, height = 16): Promise<Buffer> => {
  const sharp = await loadSharp();
  const gif = await makeAnimatedGif(frames, width, height);
  return sharp(gif, { animated: true }).webp().toBuffer();
};

/** The first bytes of formats the studio refuses; enough for a magic-byte sniff. */
export const REFUSED_HEADERS = {
  gif: Buffer.from('GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;', 'latin1'),
  svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"></svg>'),
  heic: Buffer.from([0, 0, 0, 0x18, ...Buffer.from('ftypheic'), 0, 0, 0, 0]),
} as const;
