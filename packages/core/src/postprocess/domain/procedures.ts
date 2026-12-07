import { UPSCALE_LONG_SIDE, UPSCALE_MAX_SIDE } from '@onart/contracts';

import type { PostProcessKind, UpscaleSize } from '@onart/contracts';

/** A pixel size. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** What a procedure makes of a source size: the output size, or why it cannot run. */
export type PostProcessPlan =
  | { readonly kind: 'ok'; readonly target: Size }
  | { readonly kind: 'refused'; readonly reason: string };

interface Procedure {
  /** Bumped when the engine graph changes: it is part of the frame key, so old children are not reused. */
  readonly version: number;
  plan(source: Size, size?: UpscaleSize): PostProcessPlan;
}

/** The source's sides with the long one on `longSide`, the other by the source's aspect (rounded, never 0). */
const fitLongSide = (source: Size, longSide: number): Size => {
  const long = Math.max(source.width, source.height);
  const scale = (side: number): number =>
    side === long ? longSide : Math.max(1, Math.round((side * longSide) / long));
  return { width: scale(source.width), height: scale(source.height) };
};

/** The long side to 2048, the other side by the source's aspect (rounded, never 0). */
const planUpscale2048 = (source: Size): PostProcessPlan => {
  const long = Math.max(source.width, source.height);
  if (long >= UPSCALE_LONG_SIDE) {
    return {
      kind: 'refused',
      reason: `The frame is already ${String(source.width)}×${String(source.height)}: its long side is not below ${String(UPSCALE_LONG_SIDE)}`,
    };
  }
  return { kind: 'ok', target: fitLongSide(source, UPSCALE_LONG_SIDE) };
};

/**
 * `upscale`: the long side from `{ scale }` (the long side times it, rounded) or `{ longSide }`, the other side by the aspect. Refused
 * when the long side would not rise above the frame's, or a side passes what `ImageScale` takes (a named constant, 16384).
 */
const planUpscale = (source: Size, size?: UpscaleSize): PostProcessPlan => {
  const long = Math.max(source.width, source.height);
  if (size === undefined) {
    return { kind: 'refused', reason: 'An upscale needs a size: a scale or a long side' };
  }
  const longSide = 'scale' in size ? Math.round(long * size.scale) : size.longSide;
  if (longSide <= long) {
    return {
      kind: 'refused',
      reason: `The frame is already ${String(source.width)}×${String(source.height)}: a long side of ${String(longSide)} is not above ${String(long)}`,
    };
  }
  const target = fitLongSide(source, longSide);
  if (Math.max(target.width, target.height) > UPSCALE_MAX_SIDE) {
    return {
      kind: 'refused',
      reason: `A ${String(target.width)}×${String(target.height)} picture is past the ${String(UPSCALE_MAX_SIDE)} px the resize takes`,
    };
  }
  return { kind: 'ok', target };
};

/** A procedure that only changes pixels (the cutout's alpha, the restorer's cleaning, the whitened ground) keeps the source's size. */
const planSameSize = (source: Size): PostProcessPlan => ({
  kind: 'ok',
  target: { width: source.width, height: source.height },
});

const PROCEDURES: Record<PostProcessKind, Procedure> = {
  'upscale-2048': { version: 1, plan: planUpscale2048 },
  upscale: { version: 1, plan: planUpscale },
  cutout: { version: 1, plan: planSameSize },
  restore: { version: 1, plan: planSameSize },
  whiten: { version: 1, plan: planSameSize },
};

/** The procedure's version (part of the frame key). */
export const procedureVersion = (kind: PostProcessKind): number => PROCEDURES[kind].version;

/** What `kind` makes of an image of `source` size (an `upscale` of `size`): its output size, or the reason it refuses. */
export const planPostProcess = (
  kind: PostProcessKind,
  source: Size,
  size?: UpscaleSize,
): PostProcessPlan => PROCEDURES[kind].plan(source, size);
