import { AREA_KINDS } from '@onart/contracts';

import { clamp } from '../../lib/index.ts';

import type { AreaKind } from '@onart/contracts';
import type { Point, Size } from '../c-image-stage/zoom.ts';

/** What a stroke does to the painted area: the brush adds to it, the eraser takes from it. */
export type MaskTool = 'brush' | 'eraser';

/** The kinds of area a mask holds: `remove` is taken away and the background continued, `edit` (shown «Виправити») is redrawn by the area edit, `detail` is redrawn at full size and blended back (the contracts' `AreaKind`). */
export type MaskKind = AreaKind;

/** The kinds, in the order they are drawn and read. */
export const MASK_KINDS: readonly MaskKind[] = AREA_KINDS;

/** A table with one entry per kind, each made by `make`. */
export function byKind<T>(make: (kind: MaskKind) => T): Record<MaskKind, T> {
  return Object.fromEntries(MASK_KINDS.map((kind) => [kind, make(kind)])) as Record<MaskKind, T>;
}

/**
 * One press-drag-release of the pointer: a round tip `size` px wide (px of the frame) along `points` (frame px; one point is a dot). A
 * brush paints `kind` (the edit kind when none is said) and takes the other kind away under it; an eraser takes both.
 */
export interface Stroke {
  readonly tool: MaskTool;
  readonly size: number;
  readonly points: readonly Point[];
  readonly kind?: MaskKind;
}

/** «Очистити»: the painted area goes whole; it is a step of the history like a stroke, so undo brings it back. */
export interface ClearOp {
  readonly tool: 'clear';
}

/** A drop of the other kind's icon: the connected area under `at` becomes `to`, its pixels stay where they are. */
export interface RetagOp {
  readonly tool: 'retag';
  readonly at: Point;
  readonly to: MaskKind;
}

/** A step of the mask's history. */
export type MaskOp = Stroke | ClearOp | RetagOp;

/** The narrowest tip, in px of the frame. */
export const BRUSH_MIN = 20;
/** The widest tip, in px of the frame. */
export const BRUSH_MAX = 200;
/** The tip a fresh mask starts with, in px of the frame. */
const BRUSH_DEFAULT = 60;

/** Whether a step is a stroke (not a clear). */
export function isStroke(op: MaskOp): op is Stroke {
  return op.tool === 'brush' || op.tool === 'eraser';
}

/** The kind a stroke paints. */
export const kindOf = (stroke: Stroke): MaskKind => stroke.kind ?? 'edit';

/** The tip a fresh mask starts with: 60 px of the frame, or the frame's short side where that is less (never under `BRUSH_MIN`). */
export function defaultBrush(frame: Size): number {
  return clamp(Math.min(BRUSH_DEFAULT, frame.width, frame.height), BRUSH_MIN, BRUSH_MAX);
}

/** A box of the frame's pixels, in whole pixels: where steps may have painted. */
export interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The pixels a stroke may touch inside `frame`: its points, the tip's half-width and a pixel of soft edge; none if it lies wholly outside. */
export function strokeBox(stroke: Stroke, frame: Size): PixelBox | undefined {
  const reach = stroke.size / 2 + 1;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const at of stroke.points) {
    left = Math.min(left, at.x);
    top = Math.min(top, at.y);
    right = Math.max(right, at.x);
    bottom = Math.max(bottom, at.y);
  }
  const x = Math.max(0, Math.floor(left - reach));
  const y = Math.max(0, Math.floor(top - reach));
  const width = Math.min(frame.width, Math.ceil(right + reach)) - x;
  const height = Math.min(frame.height, Math.ceil(bottom + reach)) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

/** The smallest box that holds both boxes (either may be none). */
export function joinBoxes(
  one: PixelBox | undefined,
  other: PixelBox | undefined,
): PixelBox | undefined {
  if (one === undefined || other === undefined) {
    return one ?? other;
  }
  const x = Math.min(one.x, other.x);
  const y = Math.min(one.y, other.y);
  return {
    x,
    y,
    width: Math.max(one.x + one.width, other.x + other.width) - x,
    height: Math.max(one.y + one.height, other.y + other.height) - y,
  };
}
