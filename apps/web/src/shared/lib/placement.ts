import { clamp } from './math.ts';

/** The part of a `DOMRect` that placement reads. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A measured width and height. */
interface Size {
  width: number;
  height: number;
}

/** Where a floating layer goes (viewport coordinates) and how tall it may be. */
interface Placement {
  left: number;
  top: number;
  /** Room left on the chosen side, so a long list scrolls instead of leaving the screen. */
  maxHeight: number;
  /** True when the layer opened above its anchor because there was no room below. */
  flipped: boolean;
}

/** How a layer sits against its anchor. */
interface PlaceOptions {
  /** Distance to the anchor; 4 px for menus, 6 px for tooltips. */
  gap?: number;
  /** Distance kept to the viewport edges; 8 px. */
  margin?: number;
  /** Distance kept to the viewport's top edge (a bar the layer must not cover); `margin` when absent. */
  top?: number;
  /** Which anchor edge the layer lines up with: its left edge, its right edge, or centred. */
  align?: 'start' | 'end' | 'center';
}

const DEFAULT_GAP = 4;
const DEFAULT_MARGIN = 8;

/** The distance a menu keeps to the window's edges, 16 px: a tall menu stops short of the edge and scrolls inside (tooltips and popovers keep the default 8). */
export const MENU_EDGE = 16;

function horizontal(anchor: Box, width: number, viewport: Size, options: PlaceOptions): number {
  const margin = options.margin ?? DEFAULT_MARGIN;
  const wanted = {
    start: anchor.left,
    end: anchor.right - width,
    center: (anchor.left + anchor.right) / 2 - width / 2,
  }[options.align ?? 'start'];
  return clamp(wanted, margin, Math.max(margin, viewport.width - width - margin));
}

/**
 * Places a layer under `anchor`, flipping above it when the room below is too small and the room
 * above is bigger; if neither side holds the whole layer it takes the larger side and reports a
 * `maxHeight` so the layer scrolls. A layer that hangs from a point (a context menu), with no anchor to cover, slides up to use the window's height instead. Pure: callers measure and apply the numbers.
 */
export function placeBelow(
  anchor: Box,
  size: Size,
  viewport: Size,
  options: PlaceOptions = {},
): Placement {
  const gap = options.gap ?? DEFAULT_GAP;
  const margin = options.margin ?? DEFAULT_MARGIN;
  const topEdge = options.top ?? margin;
  const left = horizontal(anchor, size.width, viewport, options);
  const below = viewport.height - margin - (anchor.bottom + gap);
  const above = anchor.top - gap - topEdge;
  if (size.height <= below) {
    return { left, top: anchor.bottom + gap, maxHeight: below, flipped: false };
  }
  if (size.height <= above) {
    return { left, top: anchor.top - gap - size.height, maxHeight: above, flipped: true };
  }
  if (anchor.top === anchor.bottom) {
    // a point covers nothing: a tall context menu opened low slides up and scrolls only what the window cannot hold
    const top = Math.max(topEdge, viewport.height - margin - size.height);
    return { left, top, maxHeight: viewport.height - margin - top, flipped: false };
  }
  if (above > below) {
    return { left, top: anchor.top - gap - above, maxHeight: above, flipped: true };
  }
  return { left, top: anchor.bottom + gap, maxHeight: Math.max(below, 0), flipped: false };
}

/**
 * Places a tooltip: centred under its anchor, clamped to the viewport, and above it when the room
 * below is too small. Every tooltip opens the same way, also at the right edge (the clamp keeps it on screen).
 * With `above` it opens over the anchor instead (a button whose neighbour stands under it, a tile's apply-parameters over the
 * dislike), and under it only when the room above is too small.
 */
export function placeTooltip(anchor: Box, size: Size, viewport: Size, above = false): Placement {
  const options = { gap: 6, margin: DEFAULT_MARGIN, align: 'center' } as const;
  const room = anchor.top - options.gap - options.margin;
  if (above && size.height <= room) {
    return {
      left: horizontal(anchor, size.width, viewport, options),
      top: anchor.top - options.gap - size.height,
      maxHeight: room,
      flipped: true,
    };
  }
  return placeBelow(anchor, size, viewport, options);
}

/** Places the floating `el` by its `target` as {@link placeTooltip} does, measuring both and the window: the one reading every floating card or bubble takes. */
export function placeBy(target: Element, el: HTMLElement, above = false): Placement {
  return placeTooltip(
    target.getBoundingClientRect(),
    { width: el.offsetWidth, height: el.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
    above,
  );
}
