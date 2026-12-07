/**
 * The sides a model lets a frame have: each from `minSide` to `maxSide`, in whole pixels, and `maxPixels` the most pixels a frame
 * holds (width × height) where the makers state one (a manifest's `limits`).
 */
export interface SizeLimits {
  readonly minSide: number;
  readonly maxSide: number;
  readonly maxPixels?: number | undefined;
}

/** The most pixels a frame holds; no end where the limits state none. */
const pixelsOf = (limits: SizeLimits | undefined): number =>
  limits?.maxPixels ?? Number.POSITIVE_INFINITY;

/**
 * The largest «Розмір» (the side of the square with the frame's pixel count) a model takes: its `maxSide`, or the side of the square
 * of `maxPixels` where that is smaller. No `limits`: no end.
 */
export function largestAreaSide(limits?: SizeLimits): number {
  if (limits === undefined) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.min(limits.maxSide, Math.floor(Math.sqrt(pixelsOf(limits))));
}

/** A width and a height in px. */
export interface AreaSides {
  readonly width: number;
  readonly height: number;
}

/** The sides of a tile `W:H` (two whole numbers) reduced by their gcd, or `undefined` for anything else. */
function tileSides(aspect: string): { w: number; h: number } | undefined {
  const match = /^(\d+):(\d+)$/.exec(aspect);
  const w = Number(match?.[1]);
  const h = Number(match?.[2]);
  if (match === null || !(w > 0) || !(h > 0)) {
    return undefined;
  }
  let [a, b] = [w, h];
  while (b !== 0) {
    [a, b] = [b, a % b];
  }
  return { w: w / a, h: h / a };
}

/**
 * The sides of a `ratio` frame with the pixel count of a `base × base` square, unrounded:
 * `w = base·√ratio`, `h = base/√ratio`, both scaled together by `maxSide / max(w, h)` when the long side passes
 * `maxSide` (or the pixel count passes `maxPixels`), and then scaled up by `minSide / min(w, h)` when the short side is under
 * `minSide` — only if the long side and the pixel count stay within their ends (otherwise the frame is left, and the clamp of
 * {@link sizeAtArea} bends it).
 * Without `limits` the sides are not scaled. Pure.
 */
export function areaSides(ratio: number, base: number, limits?: SizeLimits): AreaSides {
  let width = base * Math.sqrt(ratio);
  let height = base / Math.sqrt(ratio);
  if (limits === undefined) {
    return { width, height };
  }
  const down = Math.min(
    1,
    limits.maxSide / Math.max(width, height),
    Math.sqrt(pixelsOf(limits) / (width * height)),
  );
  width *= down;
  height *= down;
  const short = Math.min(width, height);
  if (short < limits.minSide) {
    const up = limits.minSide / short;
    const grown = { long: Math.max(width, height) * up, pixels: width * height * up * up };
    if (grown.long <= limits.maxSide && grown.pixels <= pixelsOf(limits)) {
      width *= up;
      height *= up;
    }
  }
  return { width, height };
}

/** The whole-pixel bounds of a side; no `limits`: one px up to no end. */
export function sideBounds(limits?: SizeLimits): { min: number; max: number } {
  return { min: limits?.minSide ?? 1, max: limits?.maxSide ?? Number.POSITIVE_INFINITY };
}

/** A side rounded to a whole pixel and put inside the limits. */
export function fitSide(side: number, limits?: SizeLimits): number {
  const { min, max } = sideBounds(limits);
  return Math.min(max, Math.max(min, Math.round(side)));
}

/**
 * Whole-pixel sides brought inside `maxPixels`: rounding may pass it by a few pixels, which the shorter side gives back. The sides
 * stay as they are where the limits state no area or the sides are within it; a square gives back on both.
 */
function withinPixels(sides: AreaSides, limits: SizeLimits | undefined): AreaSides {
  const pixels = pixelsOf(limits);
  if (sides.width * sides.height <= pixels) {
    return sides;
  }
  const min = sideBounds(limits).min;
  if (sides.width === sides.height) {
    const square = Math.max(min, Math.floor(Math.sqrt(pixels)));
    return { width: square, height: square };
  }
  return sides.width >= sides.height
    ? { width: sides.width, height: Math.max(min, Math.floor(pixels / sides.width)) }
    : { width: Math.max(min, Math.floor(pixels / sides.height)), height: sides.height };
}

/**
 * A size brought inside the limits with its shape kept: scaled down together until the long side is within `maxSide` and the pixel
 * count within `maxPixels`, each side then a whole pixel held within the sides. A size already inside comes back as it is.
 */
export function fitSizeInto(size: AreaSides, limits?: SizeLimits): AreaSides {
  if (limits === undefined) {
    return size;
  }
  const scale = Math.min(
    1,
    limits.maxSide / Math.max(size.width, size.height),
    Math.sqrt(pixelsOf(limits) / (size.width * size.height)),
  );
  return withinPixels(
    { width: fitSide(size.width * scale, limits), height: fitSide(size.height * scale, limits) },
    limits,
  );
}

/** `W:H` as a number (width over height); 1 for anything else. */
export function ratioOfAspect(aspect: string): number {
  const [w, h] = aspect.split(':').map(Number);
  return w !== undefined && h !== undefined && w > 0 && h > 0 ? w / h : 1;
}

/** A ratio laid on an area as a number: the long side rounded from {@link areaSides}, the short one from it by the ratio. */
function roundedSides(ratio: number, base: number, limits: SizeLimits | undefined): AreaSides {
  const raw = areaSides(ratio, base, limits);
  const wide = ratio >= 1;
  const long = Math.round(wide ? raw.width : raw.height);
  const short = Math.round(wide ? long / ratio : long * ratio);
  return withinPixels(
    wide
      ? { width: fitSide(long, limits), height: fitSide(short, limits) }
      : { width: fitSide(short, limits), height: fitSide(long, limits) },
    limits,
  );
}

/** A tile's lattice at `base`: `W·k × H·k`, `k` the whole multiple nearest the base's area, kept inside the limits (the sides and the pixel count); none when no `k` fits. */
function latticeSides(
  tile: { w: number; h: number },
  base: number,
  limits: SizeLimits | undefined,
): AreaSides | undefined {
  const { min, max } = sideBounds(limits);
  const lowest = Math.max(1, Math.ceil(min / Math.min(tile.w, tile.h)));
  const highest = Math.min(
    Math.floor(max / Math.max(tile.w, tile.h)),
    Math.floor(Math.sqrt(pixelsOf(limits) / (tile.w * tile.h))),
  );
  if (lowest > highest) {
    return undefined;
  }
  const k = Math.min(highest, Math.max(lowest, Math.round(base / Math.sqrt(tile.w * tile.h))));
  return { width: tile.w * k, height: tile.h * k };
}

/**
 * The size «Розмір» `base` gives a frame of `shape`, in whole pixels. A tile (`'W:H'`, reduced by its gcd) lays its
 * lattice: `k = round(base / √(W·H))` kept to the multiples that hold both sides inside `minSide` / `maxSide`, the size
 * `W·k × H·k`, so its ratio is exact: 16:9 at 1024 is 1360 × 765, at 768 it is 1024 × 576 and at 2048 it is 2048 × 1152. A
 * numeric ratio (an init's own proportion, a held custom ratio) or a tile no `k` fits takes the round: the long side
 * rounded from {@link areaSides}, the short one from it by the ratio, both clamped. Pure: `core` `resolveSize` and the SPA's
 * panel both call it, so the studio's size and the one on screen cannot drift apart.
 */
export function sizeAtArea(shape: number | string, base: number, limits?: SizeLimits): AreaSides {
  const tile = typeof shape === 'string' ? tileSides(shape) : undefined;
  const ratio = typeof shape === 'number' ? shape : ratioOfAspect(shape);
  return (
    (tile === undefined ? undefined : latticeSides(tile, base, limits)) ??
    roundedSides(ratio, base, limits)
  );
}

/**
 * The «Розмір» a width and height amount to: the side of the square with their pixel count, to the nearest 8
 * (`round(√(w·h) / 8)·8`). A label of the area, so a 1360 × 765 frame still says 1024. The parameters panel and a gallery
 * tile's tag both say it.
 */
export function equivalentBase(size: AreaSides): number {
  return Math.max(8, Math.round(Math.sqrt(size.width * size.height) / 8) * 8);
}

/** The size a ratio tile (`W:H`) gets at «Розмір» `base`: {@link sizeAtArea} of the tile. */
export const profileSize = (aspect: string, base: number, limits: SizeLimits): AreaSides =>
  sizeAtArea(aspect, base, limits);

/** The sizes are the same. */
export const sameSize = (a: AreaSides, b: AreaSides): boolean =>
  a.width === b.width && a.height === b.height;

/** The partner of `side` at `value` under a locked `ratio`, a whole pixel (not yet inside the limits). */
const partnerOf = (side: 'width' | 'height', value: number, ratio: number): number =>
  Math.round(side === 'width' ? value / ratio : value * ratio);

/**
 * The whole values `side` can take while the proportions are locked at `ratio`: the ones whose partner side stays
 * inside the limits too, and whose frame holds no more than `maxPixels`. A ratio so narrow that no value qualifies gets the whole range (the partner is then
 * clamped and the ratio bends).
 */
export function sideRange(
  side: 'width' | 'height',
  ratio: number,
  limits: SizeLimits,
): { min: number; max: number } {
  const { min, max } = sideBounds(limits);
  // a side is its partner times `factor`: a width is its partner times the ratio, a height its partner over it
  const factor = side === 'width' ? ratio : 1 / ratio;
  const inside = (value: number): boolean => {
    const partner = partnerOf(side, value, ratio);
    return partner >= min && partner <= max && value * partner <= pixelsOf(limits);
  };
  let lo = Math.max(min, Math.ceil((min - 0.5) * factor));
  while (lo > min && inside(lo - 1)) {
    lo -= 1;
  }
  while (lo <= max && !inside(lo)) {
    lo += 1;
  }
  let hi = Math.min(max, Math.floor((max + 0.5) * factor));
  while (hi < max && inside(hi + 1)) {
    hi += 1;
  }
  while (hi >= min && !inside(hi)) {
    hi -= 1;
  }
  return lo <= hi ? { min: lo, max: hi } : { min, max };
}

/**
 * The whole values a side can take while the proportions are free and its partner side stands at `partner`: from `minSide` to
 * `maxSide`, or to the most `maxPixels` allow beside the partner.
 */
export function freeSideRange(partner: number, limits: SizeLimits): { min: number; max: number } {
  const { min, max } = sideBounds(limits);
  const byPixels = Math.floor(pixelsOf(limits) / Math.max(1, partner));
  return { min, max: Math.max(min, Math.min(max, byPixels)) };
}

/**
 * The size when `side` is set to `value` and the proportions are locked at `ratio`: the typed side as typed (kept inside
 * the range its partner allows), the other side the nearest whole pixel.
 */
export function followRatio(
  side: 'width' | 'height',
  value: number,
  ratio: number,
  limits: SizeLimits,
): AreaSides {
  const range = sideRange(side, ratio, limits);
  const own = Math.min(range.max, Math.max(range.min, fitSide(value, limits)));
  const partner = fitSide(partnerOf(side, own, ratio), limits);
  return side === 'width' ? { width: own, height: partner } : { width: partner, height: own };
}

/**
 * The ratio tile whose proportions `size` has: the one whose size, followed from either side, comes out
 * as `size` itself (the rounding of whole pixels decides, not a tolerance). `undefined` when none does.
 */
export function tileOf(
  size: AreaSides,
  aspects: readonly string[],
  limits: SizeLimits,
): string | undefined {
  return aspects.find((aspect) => {
    const ratio = ratioOfAspect(aspect);
    return (
      sameSize(followRatio('width', size.width, ratio, limits), size) ||
      sameSize(followRatio('height', size.height, ratio, limits), size)
    );
  });
}
