import { createHash } from 'node:crypto';

import type { StubPayload } from './stub-payload.ts';

type Rgb = readonly [number, number, number];

const RGBA = 4;
const NOISE = 24;
const TILE = 16;
const BAND = 4;
/** `patch`: how far the picture is pulled toward the base's colour, and the patch toward the mask's. */
const PATCH_BASE = 0.6;
const PATCH_MIX = 0.7;

const digest = (text: string): Buffer => createHash('sha256').update(text).digest();
const colourOf = (bytes: Buffer, at = 0): Rgb => [
  bytes[at] ?? 0,
  bytes[at + 1] ?? 0,
  bytes[at + 2] ?? 0,
];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** xorshift32: a tiny deterministic noise source. */
const makeNoise = (seed: number): (() => number) => {
  let state = seed === 0 ? 0x9e3779b9 : seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0xffffffff;
  };
};

/** What decides the picture: the whole payload but where it is saved (that holds the job id). */
const pictureKey = (payload: StubPayload): Buffer =>
  digest(JSON.stringify({ ...payload, output: undefined }));

/** The base colour of one pixel: the gradient, a ref's tile column, the init's tint. */
const baseColour = (payload: StubPayload, scene: Scene, x: number, y: number): Rgb => {
  const t = Math.min(1, Math.max(0, (x * scene.dx + y * scene.dy) / scene.span + 0.5));
  let colour = mix(scene.from, scene.to, t);
  if (scene.tiles.length > 0) {
    const column = Math.min(
      scene.tiles.length - 1,
      Math.floor((x * scene.tiles.length) / payload.width),
    );
    const shade = (Math.floor(x / TILE) + Math.floor(y / TILE)) % 2 === 0 ? 0.55 : 0.35;
    colour = mix(colour, scene.tiles[column] ?? colour, shade);
  }
  if (scene.tint !== undefined) {
    colour = mix(colour, scene.tint.colour, scene.tint.strength);
  }
  if (scene.patch !== undefined && inMiddle(payload, x, y)) {
    colour = mix(colour, scene.patch, PATCH_MIX);
  }
  return colour;
};

/** Whether a pixel is inside the middle half of the frame, where `patch` lays its patch (the mask's stand-in: the stub reads no pixels). */
const inMiddle = (payload: StubPayload, x: number, y: number): boolean =>
  x >= payload.width / 4 &&
  x < (payload.width * 3) / 4 &&
  y >= payload.height / 4 &&
  y < (payload.height * 3) / 4;

interface Scene {
  readonly from: Rgb;
  readonly to: Rgb;
  readonly dx: number;
  readonly dy: number;
  readonly span: number;
  readonly tiles: readonly Rgb[];
  readonly tint: { readonly colour: Rgb; readonly strength: number } | undefined;
  /** `patch`: the colour of the patch laid over the middle of the frame. */
  readonly patch: Rgb | undefined;
  readonly bands: readonly { readonly y: number; readonly colour: Rgb; readonly alpha: number }[];
}

/** The pull toward the init image's colour: `tint` by its strength, `patch` by a fixed share. */
const tintOf = (payload: StubPayload): Scene['tint'] => {
  if (payload.init === undefined) {
    return undefined;
  }
  const colour = colourOf(digest(payload.init.image));
  if (payload.pattern === 'tint') {
    return { colour, strength: payload.init.strength };
  }
  return payload.pattern === 'patch' ? { colour, strength: PATCH_BASE } : undefined;
};

/** The pictures that paint a tile column: a `mosaic`'s refs, a `guided` picture's named inputs. */
const tilesOf = (payload: StubPayload): string[] => {
  if (payload.pattern === 'mosaic') {
    return payload.refs;
  }
  return payload.pattern === 'guided' ? Object.values(payload.images ?? {}).flat() : [];
};

const makeScene = (payload: StubPayload, key: Buffer): Scene => {
  const angle = ((key[6] ?? 0) / 255) * 2 * Math.PI;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  return {
    from: colourOf(key, 0),
    to: colourOf(key, 3),
    dx,
    dy,
    span: Math.max(1, Math.abs(dx) * payload.width + Math.abs(dy) * payload.height),
    tiles: tilesOf(payload).map((name) => colourOf(digest(name))),
    tint: tintOf(payload),
    patch:
      payload.pattern === 'patch' && payload.mask !== undefined
        ? colourOf(digest(payload.mask))
        : undefined,
    bands: payload.loras.map((lora, index) => ({
      y: Math.floor(((index + 1) * payload.height) / (payload.loras.length + 1)),
      colour: colourOf(digest(lora.name)),
      alpha: Math.min(1, Math.max(0, Math.abs(lora.strength) / 1.5)),
    })),
  };
};

/** A pixel size to paint a payload at (the live preview's, smaller than the saved picture). */
interface PaintSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Paints a `stub/1` payload as opaque 8-bit RGBA: a two-colour gradient at an angle (all
 * three from the payload's hash, so seed and prompt change it), a tile column per ref
 * (`mosaic`), a pull toward the init's colour by `strength` (`tint`), the init's colour with a patch over the middle (`patch`), a band per LoRA, plus
 * seeded noise. Pure and deterministic: the same payload (whatever its `output`) gives the
 * same pixels. With `size` it paints the same picture (the key still comes from the whole payload, so
 * the composition is the saved one's) at that size, for the live preview.
 */
export const renderStub = (payload: StubPayload, size?: PaintSize): Uint8ClampedArray => {
  const key = pictureKey(payload);
  const sized: StubPayload = size === undefined ? payload : { ...payload, ...size };
  const scene = makeScene(sized, key);
  const noise = makeNoise(key.readUInt32BE(8));
  const pixels = new Uint8ClampedArray(sized.width * sized.height * RGBA);
  for (let y = 0; y < sized.height; y += 1) {
    const band = scene.bands.find((one) => y >= one.y - BAND / 2 && y < one.y + BAND / 2);
    for (let x = 0; x < sized.width; x += 1) {
      let colour = baseColour(sized, scene, x, y);
      if (band !== undefined) {
        colour = mix(colour, band.colour, band.alpha);
      }
      const grain = (noise() - 0.5) * NOISE;
      const at = (y * sized.width + x) * RGBA;
      pixels[at] = colour[0] + grain;
      pixels[at + 1] = colour[1] + grain;
      pixels[at + 2] = colour[2] + grain;
      pixels[at + 3] = 255;
    }
  }
  return pixels;
};

/** The longest side of a live preview, in pixels. */
const PREVIEW_LONG_SIDE = 256;
/** The grey a young preview fades toward. */
const GREY = 128;

/** The size of the stub's live preview: the saved picture's aspect with the long side at most 256 px, never enlarged. */
export const previewSize = (payload: Pick<StubPayload, 'width' | 'height'>): PaintSize => {
  const scale = Math.min(1, PREVIEW_LONG_SIDE / Math.max(payload.width, payload.height));
  return {
    width: Math.max(1, Math.round(payload.width * scale)),
    height: Math.max(1, Math.round(payload.height * scale)),
  };
};

/** A rectangle of pixels: `left` and `top` inclusive, `right` and `bottom` exclusive. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The mean red, green and blue of a box of RGBA pixels. */
const blockMean = (pixels: Uint8ClampedArray, size: PaintSize, box: Box): number[] => {
  const sum = [0, 0, 0];
  for (let y = box.top; y < box.bottom; y += 1) {
    for (let x = box.left; x < box.right; x += 1) {
      const at = (y * size.width + x) * RGBA;
      for (let channel = 0; channel < sum.length; channel += 1) {
        sum[channel] = (sum[channel] ?? 0) + (pixels[at + channel] ?? 0);
      }
    }
  }
  const count = (box.bottom - box.top) * (box.right - box.left);
  return sum.map((total) => total / count);
};

/** Paints a box one opaque colour. */
const fillBox = (
  pixels: Uint8ClampedArray,
  size: PaintSize,
  box: Box,
  colour: readonly number[],
): void => {
  for (let y = box.top; y < box.bottom; y += 1) {
    for (let x = box.left; x < box.right; x += 1) {
      const at = (y * size.width + x) * RGBA;
      pixels[at] = colour[0] ?? 0;
      pixels[at + 1] = colour[1] ?? 0;
      pixels[at + 2] = colour[2] ?? 0;
      pixels[at + 3] = 255;
    }
  }
};

/**
 * The stub's stand-in for a latent preview at progress `t` (step / steps, 0..1): the picture painted by
 * `renderStub` at `size`, pixelated into blocks of about `16 * (1 - t) + 1` pixels (the block's mean colour) and
 * blended toward grey by `(1 - t) * 0.6`, so it sharpens as the steps go and is the plain picture at `t = 1`.
 * Pure and deterministic.
 */
export const renderPreviewStep = (
  base: Uint8ClampedArray,
  size: PaintSize,
  t: number,
): Uint8ClampedArray => {
  const block = Math.max(1, Math.round(16 * (1 - t) + 1));
  const grey = Math.min(1, Math.max(0, (1 - t) * 0.6));
  const pixels = new Uint8ClampedArray(base.length);
  for (let top = 0; top < size.height; top += block) {
    for (let left = 0; left < size.width; left += block) {
      const box = {
        left,
        top,
        right: Math.min(size.width, left + block),
        bottom: Math.min(size.height, top + block),
      };
      const mean = blockMean(base, size, box);
      const colour = mean.map((value) => value * (1 - grey) + GREY * grey);
      fillBox(pixels, size, box, colour);
    }
  }
  return pixels;
};

/**
 * Paints the stub's stand-in for a post-processed image: opaque 8-bit RGBA of exactly
 * `width` × `height`, a two-colour diagonal gradient and a few stripes, all from the source's
 * sha256 (the stub never reads the source's pixels). Pure and fast (integer maths, no
 * noise, so a 2048 px frame encodes in milliseconds); the same source and size give the same
 * pixels.
 */
export const renderUpscaled = (
  sourceSha256: string,
  width: number,
  height: number,
): Uint8ClampedArray => {
  const key = Buffer.from(sourceSha256, 'hex');
  const from = colourOf(key, 0);
  const to = colourOf(key, 3);
  const stripe = colourOf(key, 6);
  const gap = Math.max(1, Math.floor(height / 8));
  const pixels = new Uint8ClampedArray(width * height * RGBA);
  const span = width + height;
  for (let y = 0; y < height; y += 1) {
    const striped = y % gap < Math.max(1, gap / 16);
    for (let x = 0; x < width; x += 1) {
      const t = (x + y) / span;
      const at = (y * width + x) * RGBA;
      pixels[at] = striped ? stripe[0] : from[0] + (to[0] - from[0]) * t;
      pixels[at + 1] = striped ? stripe[1] : from[1] + (to[1] - from[1]) * t;
      pixels[at + 2] = striped ? stripe[2] : from[2] + (to[2] - from[2]) * t;
      pixels[at + 3] = 255;
    }
  }
  return pixels;
};

/**
 * The stub's cutout: the source's deterministic picture with the corners made
 * transparent (alpha 0 outside the inscribed ellipse, 255 inside), so a test sees real RGBA.
 */
export const renderCutout = (
  sourceSha256: string,
  width: number,
  height: number,
): Uint8ClampedArray => {
  const pixels = renderUpscaled(sourceSha256, width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = (x + 0.5) / width - 0.5;
      const dy = (y + 0.5) / height - 0.5;
      pixels[(y * width + x) * RGBA + 3] = dx * dx + dy * dy <= 0.25 ? 255 : 0;
    }
  }
  return pixels;
};
