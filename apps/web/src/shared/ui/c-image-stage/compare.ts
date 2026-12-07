import { w } from '../../i18n/index.ts';
import { clamp } from '../../lib/index.ts';
import { fitScale } from './zoom.ts';

import type { ScreenBox, Size } from './zoom.ts';

/** How two frames are compared: one over the other behind a dragged border, or two panes. */
export type CompareMode = 'curtain' | 'side';

/** The segmented switch of the footer: the curtain (the default) and side by side, in the language now. */
export const compareOptions = (): readonly { value: CompareMode; label: string }[] => [
  { value: 'curtain', label: w().web.shared.ui.imageStage.compareCurtain },
  { value: 'side', label: w().web.shared.ui.imageStage.compareSide },
];

/** Where two panes lie: `row` side by side, `column` stacked. */
export type PaneAxis = 'row' | 'column';

/** Where the border starts: the middle of the picture. */
export const SPLIT_START = 0.5;
/** One ← / → moves the border by 5 % of the picture. */
const SPLIT_STEP = 0.05;
/** Shift + ← / → moves it by 1%. */
const SPLIT_FINE_STEP = 0.01;

/**
 * Side by side or stacked: the layout that lets the larger of the two frames' fitted pictures be bigger. Each pane is
 * half of `stage` (wide: the left and the right half; tall: the upper and the lower) minus `inset` px kept around the
 * picture on every side; the layout where the smaller of the frames' fit scales is higher wins, side by side on a tie.
 */
export function paneAxis(frames: readonly Size[], stage: Size, inset: number): PaneAxis {
  const score = (pane: Size): number =>
    Math.min(...frames.map((frame) => fitScale(frame, { ...pane, insetX: inset, insetY: inset })));
  const row = score({ width: stage.width / 2, height: stage.height });
  const column = score({ width: stage.width, height: stage.height / 2 });
  return row >= column ? 'row' : 'column';
}

/** The border's place along a picture's width, 0 (its left edge) to 1 (its right edge), for a pointer at `x` in the view. */
export function splitFrom(box: ScreenBox, x: number): number {
  return box.width > 0 ? clamp((x - box.x) / box.width, 0, 1) : SPLIT_START;
}

/** Where the border stands in the view, in px, for `split` of the picture's box. */
export function borderX(box: ScreenBox, split: number): number {
  return box.x + split * box.width;
}

/** The border after ← (`-1`) or → (`1`): 5 % of the picture, 1 % with Shift (`fine`); never past an edge, whole percents. */
export function nudgeSplit(split: number, direction: -1 | 1, fine: boolean): number {
  const step = fine ? SPLIT_FINE_STEP : SPLIT_STEP;
  return clamp(Math.round((split + direction * step) * 100) / 100, 0, 1);
}

/** Whether a value that came back from the footer's switch names a mode. */
export function isCompareMode(value: string): value is CompareMode {
  return value === 'curtain' || value === 'side';
}

/**
 * Where a frame of another shape lies in the common box (the first frame's pixel box): fitted whole inside it and centred, in the
 * box's own px. `frame` unknown (or empty): the whole box. The second picture and its checkerboard take this box, so the letterbox
 * around it is the stage's, never a frame's.
 */
export function containBox(frame: Size | undefined, box: Size): ScreenBox {
  if (frame === undefined || frame.width <= 0 || frame.height <= 0) {
    return { x: 0, y: 0, width: box.width, height: box.height };
  }
  const scale = Math.min(box.width / frame.width, box.height / frame.height);
  const width = frame.width * scale;
  const height = frame.height * scale;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}

/**
 * The border's place along an inner box (`containBox` of the second frame), 0 (its left edge) to 1, for `split` of the common box:
 * the second picture is cut there, so it shows from the border on and never left of it.
 */
export function splitIn(inner: ScreenBox, split: number, common: Size): number {
  return inner.width > 0 ? clamp((split * common.width - inner.x) / inner.width, 0, 1) : split;
}

/**
 * Where the border's grip stands along the border, in px from its top: the middle of the part of the picture that is in view
 * (`viewHeight` tall), so a zoomed picture whose middle is off screen still shows its grip. Half the border when none of it is in view.
 */
export function gripAt(box: ScreenBox, viewHeight: number): number {
  const top = Math.max(box.y, 0);
  const bottom = Math.min(box.y + box.height, viewHeight);
  return bottom > top ? (top + bottom) / 2 - box.y : box.height / 2;
}
