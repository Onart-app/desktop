// Fake picture bytes and the fake decoder that reads them back: what the in-memory frame files take for images.

import { createHash } from 'node:crypto';

import { AppError } from '@onart/contracts';

import type { Ground } from '@onart/contracts';
import type { CropBox, ImageInfo } from '../application/ports.ts';
import type { ImageSize, Margins } from '../domain/crop-plan.ts';

/** What a fake picture is made of (see `fakeImageBytes`). */
export interface FakeImageOptions {
  /** The container: the magic bytes sniffed. `gif`, `tiff` and `avif` are made PNG by `normalizeFakeImage`; `svg` and `heic` are formats the studio refuses. */
  readonly format?: 'png' | 'jpeg' | 'webp' | 'gif' | 'tiff' | 'avif' | 'svg' | 'heic';
  /** The (oriented) pixel size the fake decoder reports; 64 × 48 by default. */
  readonly width?: number;
  readonly height?: number;
  readonly alpha?: boolean;
  /** What the fake decoder reports of the picture's ground; `white` by default. */
  readonly ground?: Ground;
  /** Any text; different salts make different bytes (and so different hashes) of the same picture. */
  readonly salt?: string;
  /** More than one page or frame: an animated picture, refused as `format`. */
  readonly animated?: boolean;
  /** Passes the sniff but does not decode: refused as `unreadable`. */
  readonly broken?: boolean;
  /** Over the decoder's pixel limit: refused as `too-large`. */
  readonly huge?: boolean;
}

const ascii = (text: string): number[] => [...new TextEncoder().encode(text)];

const MAGIC: Record<NonNullable<FakeImageOptions['format']>, readonly number[]> = {
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  jpeg: [0xff, 0xd8, 0xff, 0xe0],
  webp: [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')],
  gif: ascii('GIF89a'),
  tiff: [0x49, 0x49, 0x2a, 0x00],
  avif: [0, 0, 0, 0x18, ...ascii('ftypavif')],
  svg: ascii('<svg '),
  heic: [0, 0, 0, 0x18, ...ascii('ftypheic')],
};

const FAKE_MARK = '\n#fake:';

/**
 * Bytes a `makeMemoryFrameFiles().inspectBytes` reads as a picture: the format's magic bytes, then the options as
 * JSON after a marker. Not a real image (the infra tests use real ones); enough for the use cases, which only
 * need the format, size and hash the port reports.
 */
export const fakeImageBytes = (options: FakeImageOptions = {}): Uint8Array =>
  Uint8Array.from([
    ...MAGIC[options.format ?? 'png'],
    ...new TextEncoder().encode(`${FAKE_MARK}${JSON.stringify(options)}`),
  ]);

/** The options with the defaults filled in. */
type FakeLook = FakeImageOptions & {
  width: number;
  height: number;
  alpha: boolean;
  ground: Ground;
};

const FAKE_DEFAULTS = { width: 64, height: 48, alpha: false, ground: 'white' } as const;

/** The options a fake picture was made with (see `fakeImageBytes`), with the defaults filled in. */
const optionsOf = (bytes: Uint8Array): FakeLook => {
  const text = new TextDecoder().decode(bytes);
  const mark = text.indexOf(FAKE_MARK);
  const given =
    mark < 0 ? {} : (JSON.parse(text.slice(mark + FAKE_MARK.length)) as FakeImageOptions);
  return { ...FAKE_DEFAULTS, ...given };
};

/** The first of `formats` whose magic bytes `bytes` begin with, or undefined. */
const formatAmong = <F extends keyof typeof MAGIC>(
  bytes: Uint8Array,
  formats: readonly F[],
): F | undefined =>
  formats.find(
    (name) =>
      bytes.length >= MAGIC[name].length &&
      MAGIC[name].every((byte, index) => bytes[index] === byte),
  );

/** The formats the studio stores, and the ones an import makes PNG. */
const STORED = ['png', 'jpeg', 'webp'] as const;
const CONVERTED = ['gif', 'tiff', 'avif'] as const;

/** Marker options that make the fake decoder refuse, and the reason it gives. */
const REFUSALS = [
  ['animated', 'format'],
  ['huge', 'too-large'],
  ['broken', 'unreadable'],
] as const;

/** Refuses like the port does: `INVALID_INPUT` with the reason in the details. */
const refuse = (reason: (typeof REFUSALS)[number][1]): never => {
  throw new AppError('INVALID_INPUT', `The file is not accepted: ${reason}`, {
    details: { reason },
  });
};

/** The format and look of fake bytes of one of `formats`: any other bytes are refused as `format`, a flagged one as the flag says. */
const acceptedLook = <F extends keyof typeof MAGIC>(
  bytes: Uint8Array,
  formats: readonly F[],
): { format: F; options: FakeLook } => {
  const format = formatAmong(bytes, formats);
  if (format === undefined) {
    return refuse('format');
  }
  const options = optionsOf(bytes);
  const flagged = REFUSALS.find(([flag]) => options[flag]);
  if (flagged !== undefined) {
    return refuse(flagged[1]);
  }
  return { format, options };
};

/** The fake decoder: what the port would answer for these bytes (`inspectBytes`'s contract). */
export const readFakeImage = (bytes: Uint8Array): ImageInfo => {
  const { format, options } = acceptedLook(bytes, STORED);
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    format,
    width: options.width,
    height: options.height,
    hasAlpha: options.alpha,
    ground: options.ground,
  };
};

/**
 * The fake of `normalizeBytes`: a stored format's bytes as they are; a fake GIF, TIFF or AVIF as a fake PNG with the same
 * look (an animated one is refused as `format`); any other bytes are refused as `format`.
 */
export const normalizeFakeImage = (bytes: Uint8Array): Uint8Array =>
  formatAmong(bytes, STORED) !== undefined
    ? bytes
    : fakeImageBytes({ ...acceptedLook(bytes, CONVERTED).options, format: 'png' });

/** The fake of `normalizeFile` over a file's bytes: the PNG made of a fake GIF, TIFF or AVIF, `undefined` for any other file. */
export const normalizeFakeFile = (bytes: Uint8Array | undefined): Uint8Array | undefined =>
  bytes !== undefined && formatAmong(bytes, CONVERTED) !== undefined
    ? normalizeFakeImage(bytes)
    : undefined;

/** The facts of bytes that are a picture; none for any other bytes (a sealed container is a file, not a picture). */
export const pictureFacts = (bytes: Uint8Array): ImageInfo | undefined => {
  try {
    return readFakeImage(bytes);
  } catch {
    return undefined; // a sealed container is a file, not a picture: it has no facts
  }
};

/** The fake of scaling a picture to `size`: a fake PNG of that size with the source's alpha and a hash of its own. */
export const resampleFakeImage = (bytes: Uint8Array, size: ImageSize): Uint8Array => {
  const facts = readFakeImage(bytes);
  return fakeImageBytes({
    width: size.width,
    height: size.height,
    alpha: facts.hasAlpha,
    ground: facts.ground,
    salt: `${facts.sha256}:to${String(size.width)}x${String(size.height)}`,
  });
};

/**
 * The fake of growing a picture's `visible` box by `margins`: a fake PNG of the canvas size, opaque (its margins are), with a hash of
 * its own. @throws {AppError} when the box is not inside the picture.
 */
export const growFakeImage = (
  bytes: Uint8Array,
  canvas: { visible: CropBox; margins: Margins },
): Uint8Array => {
  const { visible, margins } = canvas;
  const cut = readFakeImage(cropFakeImage(bytes, visible));
  return fakeImageBytes({
    width: visible.width + margins.left + margins.right,
    height: visible.height + margins.top + margins.bottom,
    ground: cut.ground,
    salt: `${cut.sha256}:grown${JSON.stringify(margins)}`,
  });
};

/** The fake of an area mask of `size` that leaves `keep` alone: a fake PNG of that size with a hash that tells the boxes apart. */
export const maskFakeImage = (size: ImageSize, keep: CropBox): Uint8Array =>
  fakeImageBytes({
    width: size.width,
    height: size.height,
    salt: `mask:${JSON.stringify(keep)}`,
  });

/** The fake of cutting `box` out of a picture: a fake PNG of the box's size, with the source's alpha and a hash of its own. @throws {AppError} when the box is not inside the picture. */
export const cropFakeImage = (bytes: Uint8Array, box: CropBox): Uint8Array => {
  const facts = readFakeImage(bytes);
  if (
    box.left < 0 ||
    box.top < 0 ||
    box.left + box.width > facts.width ||
    box.top + box.height > facts.height
  ) {
    throw new AppError('INVALID_INPUT', 'The crop box is not inside the picture');
  }
  return fakeImageBytes({
    width: box.width,
    height: box.height,
    alpha: facts.hasAlpha,
    ground: facts.ground,
    salt: `${facts.sha256}:${String(box.left)},${String(box.top)}`,
  });
};
