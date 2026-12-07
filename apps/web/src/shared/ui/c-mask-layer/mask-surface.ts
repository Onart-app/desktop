import type { Point, Size } from '../c-image-stage/zoom.ts';
import type { MaskKind, PixelBox, Stroke } from './mask-ops.ts';

/**
 * One raster of the painted area, of the frame's size, holding the areas of both kinds (edit and detail, apart from each other: a pixel
 * is of one kind). The seam between the mask's logic and the canvas (happy-dom has none), so the logic is tested on a fake. Strokes land on
 * it in the frame's pixels.
 */
export interface MaskSurface {
  /** Nothing is painted. */
  clear: () => void;
  /** Draws a stroke: the brush adds its kind to the painted area (and takes the other kind away under it), the eraser takes both. */
  stroke: (stroke: Stroke) => void;
  /** Turns the connected area under `at` into `to`: the same pixels, the other kind. Nothing happens where nothing is painted or the area is of that kind already. */
  retag: (at: Point, to: MaskKind) => void;
  /** The kind of the area under `at`, or `undefined` where nothing is painted. */
  kindAt: (at: Point) => MaskKind | undefined;
  /** Draws what another surface of the same make holds (the base picture) over this one. */
  paint: (from: MaskSurface) => void;
  /** Takes a stored mask (a PNG: red the edit areas, green the detail areas, or the white file of an area edit) as the painted area, replacing it; false if it cannot be read. */
  load: (src: string) => Promise<boolean>;
  /** Nothing of `kind` (of either kind without one) is painted inside `box` (the owner knows where steps may have painted, so the read stays small). */
  isEmpty: (box: PixelBox, kind?: MaskKind) => boolean;
  /** The outline of the painted area of `kind` (both kinds without one) inside `box` as SVG path data in frame px (`traceContour`), sampling every `step`-th pixel; empty where nothing is painted. */
  trace: (box: PixelBox, step: number, kind?: MaskKind) => string;
  /** How many connected areas each kind holds (what the export will say). */
  areas: () => Readonly<Record<MaskKind, number>>;
  /** The export: opaque black, white where painted, the frame's size (`toMaskPixels`); with detail areas red holds the edit areas and green the detail ones; `undefined` if it cannot be made. */
  png: () => Promise<Blob | undefined>;
  /** Draws the painted area as the stripes on the screen canvas, at the picture's current zoom `scale` (CSS px per frame px): the edit areas in grey, the detail areas in violet. */
  render: (scale: number) => void;
}

/** Makes the surfaces: the real ones draw on canvases, the tests' record. */
export interface MaskSurfaces {
  /** A surface of `frame`'s size; with a `canvas` it is the one on screen (it renders into it), without one it is hidden. */
  create: (frame: Size, canvas?: HTMLCanvasElement) => MaskSurface;
}
