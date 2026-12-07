import { AppError, FRAME_CROP_SCALE } from '@onart/contracts';

import type { FrameCropRect } from '@onart/contracts';

/** How far into the old picture, in px, the mask of a grown canvas reaches on each side that grew: the model blends over a seam, not at it. */
export const CANVAS_OVERLAP = 32;

/** A picture's size in px. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

/** A rectangle of a picture, in px from its top left corner. */
export interface PlanBox extends ImageSize {
  readonly left: number;
  readonly top: number;
}

/** The width of what a grown canvas adds on each side, in px. */
export interface Margins {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** What `frames.crop` does with a picture, settled from its size, the rectangle asked and the scale. */
export interface CropPlan {
  /** The picture's size after the scale: the pixels the rectangle is laid on. */
  readonly scaled: ImageSize;
  /** The scale changes the picture's own size, so it is resampled before it is cut. */
  readonly resampled: boolean;
  /** The scaled picture is larger than the picture itself: its pixels are the enlargement's, not the picture's own. */
  readonly pastNative: boolean;
  /** The part of the scaled picture the rectangle holds, in the scaled picture's pixels. */
  readonly visible: PlanBox;
  /** What the canvas adds beyond the picture on each side. */
  readonly margins: Margins;
  /** Some margin is added: the canvas is larger than the picture's part it keeps, and a model must draw the margin. */
  readonly grows: boolean;
  /**
   * The part of the canvas the mask leaves alone, in canvas pixels: the visible part, drawn back by `CANVAS_OVERLAP` on each side
   * that grew (never past its own half). Empty (a zero width or height) when the picture's part is too thin to leave any.
   */
  readonly keep: PlanBox;
}

/** The size of a picture after `scale`, whole pixels, never below one. */
const scaledSide = (side: number, scale: number): number => Math.max(1, Math.round(side * scale));

/** How far the mask reaches into a visible side of `length` px that grew by `margin`. */
const overlapOf = (margin: number, length: number): number =>
  margin > 0 ? Math.min(CANVAS_OVERLAP, Math.floor(length / 2)) : 0;

/**
 * Settles what `frames.crop` does: the picture scaled by `scale` (default 1), the rectangle laid on it, the part of the rectangle
 * that is picture, the margins that are not, and the part of the canvas the mask keeps. Pure.
 * @throws {AppError} `INVALID_INPUT` with `details.reason: 'outside'` and the scaled picture's size when the rectangle holds no pixel
 * of the picture, or `details.reason: 'scale'` when the scale is not one `frames.crop` takes.
 */
export const planCrop = (source: ImageSize, rect: FrameCropRect, scale = 1): CropPlan => {
  if (!(scale >= FRAME_CROP_SCALE.min && scale <= FRAME_CROP_SCALE.max)) {
    throw new AppError('INVALID_INPUT', `The scale ${String(scale)} is out of range`, {
      details: { reason: 'scale', ...FRAME_CROP_SCALE },
    });
  }
  const scaled = {
    width: scaledSide(source.width, scale),
    height: scaledSide(source.height, scale),
  };
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(scaled.width, rect.left + rect.width);
  const bottom = Math.min(scaled.height, rect.top + rect.height);
  if (right <= left || bottom <= top) {
    throw new AppError(
      'INVALID_INPUT',
      `The rectangle holds no pixel of the ${String(scaled.width)}×${String(scaled.height)} picture`,
      { details: { reason: 'outside', width: scaled.width, height: scaled.height } },
    );
  }
  const visible = { left, top, width: right - left, height: bottom - top };
  const margins = {
    left: left - rect.left,
    top: top - rect.top,
    right: rect.left + rect.width - right,
    bottom: rect.top + rect.height - bottom,
  };
  const grows = Object.values(margins).some((margin) => margin > 0);
  const inset = {
    left: overlapOf(margins.left, visible.width),
    top: overlapOf(margins.top, visible.height),
    right: overlapOf(margins.right, visible.width),
    bottom: overlapOf(margins.bottom, visible.height),
  };
  return {
    scaled,
    resampled: scaled.width !== source.width || scaled.height !== source.height,
    pastNative: scaled.width > source.width || scaled.height > source.height,
    visible,
    margins,
    grows,
    keep: {
      left: margins.left + inset.left,
      top: margins.top + inset.top,
      width: visible.width - inset.left - inset.right,
      height: visible.height - inset.top - inset.bottom,
    },
  };
};
