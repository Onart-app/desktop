import { createHash } from 'node:crypto';

import { loadSharp } from './sharp-resizer.ts';
import { pictureGround } from './sharp-pixel-steps.ts';

import type { ImageInfo } from '@onart/core';
import type { ImportRefusalReason } from '@onart/contracts';
import type { Metadata, Sharp } from 'sharp';

/** Why an image was not accepted: the reason an upload is refused with, and sharp's own words. */
export class ImageRefusal extends Error {
  readonly reason: ImportRefusalReason;
  constructor(reason: ImportRefusalReason, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ImageRefusal';
    this.reason = reason;
  }
}

type SniffedFormat = ImageInfo['format'];

/** A format of a picture the studio reads: the stored ones, and those an import converts to PNG (`image-normalize.ts`). */
export type PictureFormat = SniffedFormat | 'gif' | 'tiff' | 'avif';

const ascii = (text: string): number[] => Array.from(text, (char) => char.charCodeAt(0));

/** The magic bytes of each format: pieces `[offset, bytes]` that must all match (AVIF: an `ftyp` box of brand `avif` or `avis`). */
const SIGNATURES: readonly (readonly [PictureFormat, readonly (readonly [number, number[]])[]])[] =
  [
    ['png', [[0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]]]],
    ['jpeg', [[0, [0xff, 0xd8, 0xff]]]],
    [
      'webp',
      [
        [0, ascii('RIFF')],
        [8, ascii('WEBP')],
      ],
    ],
    ['gif', [[0, ascii('GIF8')]]],
    ['tiff', [[0, [0x49, 0x49, 0x2a, 0x00]]]],
    ['tiff', [[0, [0x4d, 0x4d, 0x00, 0x2a]]]],
    [
      'avif',
      [
        [4, ascii('ftyp')],
        [8, ascii('avif')],
      ],
    ],
    [
      'avif',
      [
        [4, ascii('ftyp')],
        [8, ascii('avis')],
      ],
    ],
  ];

/** The format the magic bytes claim among all the studio reads, or undefined for anything else. */
export const sniffPicture = (bytes: Uint8Array): PictureFormat | undefined =>
  SIGNATURES.find(([, pieces]) =>
    pieces.every(([at, magic]) => magic.every((byte, i) => bytes[at + i] === byte)),
  )?.[0];

/** The format the magic bytes claim among those the studio stores (PNG, JPEG, WebP), or undefined for anything else. */
export const sniffFormat = (bytes: Uint8Array): SniffedFormat | undefined => {
  const claimed = sniffPicture(bytes);
  return claimed === 'png' || claimed === 'jpeg' || claimed === 'webp' ? claimed : undefined;
};

/** The name sharp gives each format in `metadata().format` (AVIF is the `heif` container). */
const SHARP_NAME: Record<PictureFormat, string> = {
  png: 'png',
  jpeg: 'jpeg',
  webp: 'webp',
  gif: 'gif',
  tiff: 'tiff',
  avif: 'heif',
};

/** sharp's pixel-limit error ("Input image exceeds pixel limit"). */
const isPixelLimit = (error: unknown): boolean =>
  error instanceof Error && /pixel limit/i.test(error.message);

/**
 * Opens `bytes` in sharp as the picture its magic bytes claim and runs `work` over it: sharp's `metadata()` must agree with the sniff
 * and the picture must have one page (an animation, or a multi-page file, is `format`); sharp's pixel limit (`too-large`) guards the
 * decode, and any other failure of `work` or of the decode is `unreadable`. `failOn: 'error'`, not the default `'warning'`: phone
 * JPEGs often carry harmless warnings.
 * @throws {ImageRefusal} with the reason.
 */
export const withPicture = async <T>(
  bytes: Uint8Array,
  claimed: PictureFormat,
  work: (image: Sharp, meta: Metadata) => Promise<T>,
): Promise<T> => {
  const sharp = await loadSharp();
  try {
    const image = sharp(bytes, { failOn: 'error' });
    const meta = await image.metadata();
    if (meta.format !== SHARP_NAME[claimed] || (claimed === 'avif' && meta.compression !== 'av1')) {
      throw new ImageRefusal('format', `The bytes say ${claimed} but decode as ${meta.format}`);
    }
    if ((meta.pages ?? 1) > 1) {
      throw new ImageRefusal('format', 'Animated pictures are not accepted');
    }
    return await work(image, meta);
  } catch (error) {
    if (error instanceof ImageRefusal) {
      throw error;
    }
    throw isPixelLimit(error)
      ? new ImageRefusal('too-large', 'The picture has too many pixels', { cause: error })
      : new ImageRefusal('unreadable', 'The picture cannot be decoded', { cause: error });
  }
};

/**
 * Reads a picture the way the studio accepts one: the magic bytes name PNG, JPEG or WebP
 * (anything else is `format`); sharp's `metadata()` agrees with the sniff, the picture has one page (an animation is
 * `format`) and is within sharp's default pixel limit (`too-large`); with `decode`, the whole picture is decoded
 * once (`failOn: 'error'`, not the default `'warning'`: phone JPEGs often carry harmless warnings), so a broken
 * file is `unreadable` and no frame ever exists whose preview cannot be made. The size is the EXIF-oriented one. The ground is read from
 * the picture's edge (`pictureGround`), so a frame carries it from the moment it is filed.
 * @throws {ImageRefusal} with the reason.
 */
export const inspectImage = async (
  bytes: Uint8Array,
  options: { decode: boolean },
): Promise<ImageInfo> => {
  const claimed = sniffFormat(bytes);
  if (claimed === undefined) {
    throw new ImageRefusal('format', 'The bytes are not a PNG, JPEG or WebP image');
  }
  return withPicture(bytes, claimed, async (image, meta) => {
    if (options.decode) {
      await image.stats();
    }
    const { width, height } = meta.autoOrient;
    if (width < 1 || height < 1) {
      throw new ImageRefusal('unreadable', 'The picture has no pixels');
    }
    return {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      format: claimed,
      width,
      height,
      hasAlpha: meta.hasAlpha,
      ground: await pictureGround(image),
    };
  });
};
