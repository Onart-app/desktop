import { UPSCALE_MAX_SIDE } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { longSideOf } from './frame-size.ts';

import type { UpscaleSize } from '@onart/contracts';

/** The factors «Збільшити…» offers besides a typed long side. */
export const UPSCALE_SCALES = [2, 4] as const;

/** A frame's pixel size. */
interface Size {
  width: number;
  height: number;
}

/** The size as a few words: «×2», «×4» or «до 3000» (a long side). The one spelling of the job row's, the history's and the menu's. */
export function upscaleWord(size: UpscaleSize): string {
  return 'scale' in size ? `×${String(size.scale)}` : w().web.entities.frame.upTo(size.longSide);
}

/** The long side `size` makes of a frame whose long side is `long` (the studio rounds a factor the same way). */
export function upscaleLongSide(size: UpscaleSize, long: number): number {
  return 'scale' in size ? Math.round(long * size.scale) : size.longSide;
}

/**
 * Why `size` has nothing to do on `frame`: `small` when the result's long side would not rise above the frame's (a typed side at or
 * below it), `big` when it passes what the resize takes (`UPSCALE_MAX_SIDE`); null when it can run. The studio refuses the same two.
 */
export function upscaleBlock(size: UpscaleSize, frame: Size): 'small' | 'big' | null {
  const long = longSideOf(frame);
  const target = upscaleLongSide(size, long);
  if (target <= long) {
    return 'small';
  }
  return target > UPSCALE_MAX_SIDE ? 'big' : null;
}

/**
 * Splits the frames of a selection for `size`: `fit` can run (or their size is not known yet: the studio decides), `small` and `big`
 * count the ones `upscaleBlock` leaves out, so one toast can say why.
 */
export function splitBySize<T extends string>(
  ids: readonly T[],
  size: UpscaleSize,
  sizeOf: (id: T) => Size | undefined,
): { fit: T[]; small: number; big: number } {
  const split = { fit: [] as T[], small: 0, big: 0 };
  for (const id of ids) {
    const frame = sizeOf(id);
    const block = frame === undefined ? null : upscaleBlock(size, frame);
    if (block === null) {
      split.fit.push(id);
    } else {
      split[block] += 1;
    }
  }
  return split;
}
