import { AREA_MIN } from '@onart/contracts';

/** Channels per pixel of an RGBA buffer. */
const CHANNELS = 4;
const OPAQUE = 255;

/** The lowest alpha that counts as painted when areas are counted: the contracts' `AREA_MIN`, the one the studio reads a mask by. */
const PAINTED_MIN = AREA_MIN;

/**
 * The export's pixels from the painted area (RGBA, the painted amount in alpha): opaque black where nothing is painted and
 * white where it is, grey on an anti-aliased edge — the red channel says what changes, 255 repaint, 0 keep. With `detail` or `remove` (the
 * other kinds' coverage, RGBA, same size) the file holds the kinds in their channels, red the edit areas, green the detail areas and blue
 * the remove areas; with neither it is the white one, as the area edit has always sent it. Rewrites `rgba` in place and answers it.
 */
export function toMaskPixels(
  rgba: Uint8ClampedArray,
  others: { readonly detail?: Uint8ClampedArray; readonly remove?: Uint8ClampedArray } = {},
): Uint8ClampedArray {
  const { detail, remove } = others;
  const channels = detail !== undefined || remove !== undefined;
  for (let at = 0; at < rgba.length; at += CHANNELS) {
    const painted = rgba[at + 3] ?? 0;
    rgba[at] = painted;
    rgba[at + 1] = channels ? (detail?.[at + 3] ?? 0) : painted;
    rgba[at + 2] = channels ? (remove?.[at + 3] ?? 0) : painted;
    rgba[at + 3] = OPAQUE;
  }
  return rgba;
}

/**
 * The detail areas' coverage (RGBA, white with the green value as its alpha) of a stored mask's pixels, or `undefined` when the file
 * holds none. Green is detail only where blue is 0: the white file of an area edit has blue wherever it has green, so it holds none.
 * Read it before `fromMaskPixels` rewrites the pixels.
 */
export function detailFromMaskPixels(
  rgba: Uint8ClampedArray,
): Uint8ClampedArray<ArrayBuffer> | undefined {
  let found: Uint8ClampedArray<ArrayBuffer> | undefined;
  for (let at = 0; at < rgba.length; at += CHANNELS) {
    const green = rgba[at + 1] ?? 0;
    if (green > 0 && rgba[at + 2] === 0) {
      found ??= new Uint8ClampedArray(rgba.length);
      found.set([OPAQUE, OPAQUE, OPAQUE, green], at);
    }
  }
  return found;
}

/**
 * The remove areas' coverage (RGBA, white with the blue value as its alpha) of a stored mask's pixels, or `undefined` when the file
 * holds none. Blue is remove only where red and green are both under `AREA_MIN` and blue itself reaches it: the white file of an
 * area edit has blue wherever it has red, so it holds none. Read it before `fromMaskPixels` rewrites the pixels.
 */
export function removeFromMaskPixels(
  rgba: Uint8ClampedArray,
): Uint8ClampedArray<ArrayBuffer> | undefined {
  let found: Uint8ClampedArray<ArrayBuffer> | undefined;
  for (let at = 0; at < rgba.length; at += CHANNELS) {
    const blue = rgba[at + 2] ?? 0;
    if (blue >= PAINTED_MIN && (rgba[at] ?? 0) < PAINTED_MIN && (rgba[at + 1] ?? 0) < PAINTED_MIN) {
      found ??= new Uint8ClampedArray(rgba.length);
      found.set([OPAQUE, OPAQUE, OPAQUE, blue], at);
    }
  }
  return found;
}

/**
 * How many connected areas (four neighbours) the coverage holds: the pixels whose alpha reaches the studio's `AREA_MIN`, as the box
 * reader of a detail pass counts them.
 */
export function countAreas(rgba: Uint8ClampedArray, width: number): number {
  const seen = new Uint8Array(Math.floor(rgba.length / CHANNELS));
  let areas = 0;
  for (let start = 0; start < seen.length; start += 1) {
    if (seen[start] === 0 && (rgba[start * CHANNELS + 3] ?? 0) >= PAINTED_MIN) {
      areas += 1;
      flood({ rgba, width }, start, PAINTED_MIN, seen);
    }
  }
  return areas;
}

/**
 * The connected area at pixel `start` (the pixels with any alpha, four neighbours): their indexes. Empty where `start` is not painted.
 * It is what a drop turns into the other kind.
 */
function areaAt(rgba: Uint8ClampedArray, width: number, start: number): number[] {
  const total = Math.floor(rgba.length / CHANNELS);
  const painted = start >= 0 && start < total && (rgba[start * CHANNELS + 3] ?? 0) > 0;
  return painted ? flood({ rgba, width }, start, 1, new Uint8Array(total)) : [];
}

/**
 * Moves the connected area of `from` that holds pixel `at` (x, y) into `to`: each pixel's alpha goes over, white, and is gone from `from`.
 * The pixels the area covers do not change; only the plane that holds them does. `to` keeps what it has elsewhere (the larger alpha stands where
 * both hold some). Rewrites both buffers in place; answers how many pixels moved.
 */
export function moveArea(
  from: Uint8ClampedArray,
  to: Uint8ClampedArray,
  width: number,
  at: { x: number; y: number },
): number {
  const area = areaAt(from, width, Math.floor(at.y) * width + Math.floor(at.x));
  for (const pixel of area) {
    const place = pixel * CHANNELS;
    to.set([OPAQUE, OPAQUE, OPAQUE, Math.max(to[place + 3] ?? 0, from[place + 3] ?? 0)], place);
    from[place + 3] = 0;
  }
  return area.length;
}

/** A coverage as the area readers take it: RGBA pixels, `width` of them to a row. */
interface Coverage {
  readonly rgba: Uint8ClampedArray;
  readonly width: number;
}

/** The indexes of the pixels connected (four neighbours) to `start` whose alpha reaches `min`, marked in `seen`. */
function flood({ rgba, width }: Coverage, start: number, min: number, seen: Uint8Array): number[] {
  const found: number[] = [start];
  seen[start] = 1;
  // the list grows while it is walked: each pixel found is walked in its turn
  for (const at of found) {
    const x = at % width;
    const around = [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width];
    for (const next of around) {
      if (
        next >= 0 &&
        next < seen.length &&
        seen[next] === 0 &&
        (rgba[next * CHANNELS + 3] ?? 0) >= min
      ) {
        seen[next] = 1;
        found.push(next);
      }
    }
  }
  return found;
}

/**
 * The painted area from a stored mask's pixels (RGBA, the red channel says what changes; alpha is never read): white with the red
 * value as its alpha. Rewrites `rgba` in place and answers it.
 */
export function fromMaskPixels(rgba: Uint8ClampedArray): Uint8ClampedArray {
  for (let at = 0; at < rgba.length; at += CHANNELS) {
    const painted = rgba[at] ?? 0;
    rgba[at] = OPAQUE;
    rgba[at + 1] = OPAQUE;
    rgba[at + 2] = OPAQUE;
    rgba[at + 3] = painted;
  }
  return rgba;
}

/** Whether nothing is painted: every alpha of the RGBA buffer is 0. */
export function isUnpainted(rgba: Uint8ClampedArray): boolean {
  for (let at = 3; at < rgba.length; at += CHANNELS) {
    if (rgba[at] !== 0) {
      return false;
    }
  }
  return true;
}
