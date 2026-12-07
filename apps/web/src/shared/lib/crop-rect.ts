import { clamp } from './math.ts';

/** A rectangle of a picture in whole px of the picture, from its top left corner (the unit of `frames.crop`). */
export interface CropRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The part of a rectangle a press on the crop layer grabs: one of the eight handles, or the inside (`move`). */
export type CropGrip = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

/** A picture's size. */
export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

/** The four edges of a rectangle: also the box an edge may be dragged to (`CropReach`). */
interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The box the edges of a rectangle may be dragged within: the rectangle's edges stop at its own. */
export type CropReach = Readonly<Edges>;

/** How far a drag has gone from where the press began, in px of the picture, and whether Shift is held. */
export interface CropDrag {
  readonly dx: number;
  readonly dy: number;
  /** Keep the shape the rectangle had when the press began (Shift). */
  readonly keepRatio?: boolean;
  /** The box the dragged edges stop at; the picture's border when absent. */
  readonly reach?: CropReach;
}

/** The handles in the order they are drawn: the four corners, then the four sides. */
export const CROP_HANDLES = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'] as const;

/** The rectangle a crop starts as: the whole picture. */
export function wholePicture(size: PictureSize): CropRect {
  return { left: 0, top: 0, width: size.width, height: size.height };
}

/** Whether `rect` is still the whole picture: nothing to cut. Any smaller one, one pixel included, is a crop. */
export function isWholePicture(rect: CropRect, size: PictureSize): boolean {
  return (
    rect.left === 0 && rect.top === 0 && rect.width === size.width && rect.height === size.height
  );
}

/** The rectangle shifted by (`dx`, `dy`) and kept inside the picture: it keeps its size and stops at the edge. */
function moveCrop(rect: CropRect, dx: number, dy: number, size: PictureSize): CropRect {
  return {
    ...rect,
    left: clamp(Math.round(rect.left + dx), 0, size.width - rect.width),
    top: clamp(Math.round(rect.top + dy), 0, size.height - rect.height),
  };
}

/** The edges of a rectangle. */
export const edgesOf = (rect: CropRect): CropReach => ({
  left: rect.left,
  top: rect.top,
  right: rect.left + rect.width,
  bottom: rect.top + rect.height,
});

const rectOf = (edges: Edges): CropRect => ({
  left: edges.left,
  top: edges.top,
  width: edges.right - edges.left,
  height: edges.bottom - edges.top,
});

/** The same edges with the two axes swapped: a side drag along x is the drag along y of the transposed rectangle. */
const transposed = (edges: Edges): Edges => ({
  left: edges.top,
  top: edges.left,
  right: edges.bottom,
  bottom: edges.right,
});

/** What a drag works on: the handle held, and the box its edges stop at. */
interface Hold {
  readonly grip: CropGrip;
  readonly reach: Edges;
}

/** The edges a free drag leaves: the dragged edges move and stop at the reach and one px from the opposite edge. */
function dragEdges(start: Edges, hold: Hold, drag: CropDrag): Edges {
  const { grip, reach } = hold;
  const next = { ...start };
  if (grip.includes('w')) {
    next.left = clamp(Math.round(start.left + drag.dx), reach.left, start.right - 1);
  }
  if (grip.includes('e')) {
    next.right = clamp(Math.round(start.right + drag.dx), start.left + 1, reach.right);
  }
  if (grip.includes('n')) {
    next.top = clamp(Math.round(start.top + drag.dy), reach.top, start.bottom - 1);
  }
  if (grip.includes('s')) {
    next.bottom = clamp(Math.round(start.bottom + drag.dy), start.top + 1, reach.bottom);
  }
  return next;
}

/**
 * A corner drag that keeps the shape: the opposite corner stays, the dragged one follows the pointer as far as the shape allows, and
 * the reach and the one-pixel floor stop it. The bigger of the two free changes leads.
 */
function ratioCorner(start: Edges, free: Edges, hold: Hold, ratio: number): Edges {
  const west = hold.grip.includes('w');
  const north = hold.grip.includes('n');
  const { reach } = hold;
  const reachW = west ? start.right - reach.left : reach.right - start.left;
  const reachH = north ? start.bottom - reach.top : reach.bottom - start.top;
  const wanted = Math.max(free.right - free.left, (free.bottom - free.top) * ratio);
  const width = clamp(wanted, Math.max(1, ratio), Math.max(1, Math.min(reachW, reachH * ratio)));
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(width / ratio));
  return {
    left: west ? start.right - w : start.left,
    right: west ? start.right : start.left + w,
    top: north ? start.bottom - h : start.top,
    bottom: north ? start.bottom : start.top + h,
  };
}

/**
 * A top or bottom side drag that keeps the shape (`ratio` is width over height): the dragged side leads and the width follows about the
 * rectangle's own centre, so the side never pushes the rectangle out of the reach. A left or right side is this one on the transposed
 * rectangle (`ratioSide`).
 */
function ratioVertical(start: Edges, free: Edges, hold: Hold, ratio: number): Edges {
  const { reach } = hold;
  const north = hold.grip === 'n';
  const centre = (start.left + start.right) / 2;
  const room = Math.min(centre - reach.left, reach.right - centre) * 2;
  const along = north ? start.bottom - reach.top : reach.bottom - start.top;
  const lead = free.bottom - free.top;
  const length = Math.max(
    1,
    Math.round(clamp(lead, 1, Math.max(1, Math.min(along, room / ratio)))),
  );
  const span = Math.min(Math.max(1, Math.round(length * ratio)), Math.floor(room));
  const from = clamp(Math.round(centre - span / 2), reach.left, reach.right - span);
  return {
    left: from,
    right: from + span,
    top: north ? start.bottom - length : start.top,
    bottom: north ? start.bottom : start.top + length,
  };
}

/** A side drag that keeps the shape: a top or bottom side as it is, a left or right side through the transposed rectangle. */
function ratioSide(start: Edges, free: Edges, hold: Hold, ratio: number): Edges {
  if (hold.grip === 'n' || hold.grip === 's') {
    return ratioVertical(start, free, hold, ratio);
  }
  const grip = hold.grip === 'w' ? 'n' : 's';
  return transposed(
    ratioVertical(
      transposed(start),
      transposed(free),
      { grip, reach: transposed(hold.reach) },
      1 / ratio,
    ),
  );
}

/** The box of a picture: the reach a rectangle stays inside by default. */
function pictureReach(size: PictureSize): CropReach {
  return { left: 0, top: 0, right: size.width, bottom: size.height };
}

/**
 * The rectangle `start` becomes when `grip` is dragged. `move` shifts it inside the picture; a handle moves its edges (the opposite ones
 * stay) and stops at the drag's `reach` (the picture's border by default) and at one px, the only floor: no minimum size is invented. With
 * `keepRatio` (Shift) the rectangle keeps the shape it had when the press began: a corner follows the pointer along it, a side scales the
 * other dimension about the centre.
 */
export function dragCrop(
  start: CropRect,
  grip: CropGrip,
  drag: CropDrag,
  size: PictureSize,
): CropRect {
  if (grip === 'move') {
    return moveCrop(start, drag.dx, drag.dy, size);
  }
  const from = edgesOf(start);
  const hold = { grip, reach: drag.reach ?? pictureReach(size) };
  const free = dragEdges(from, hold, drag);
  if (drag.keepRatio !== true) {
    return rectOf(free);
  }
  const ratio = start.width / start.height;
  return rectOf(
    grip.length === 2 ? ratioCorner(from, free, hold, ratio) : ratioSide(from, free, hold, ratio),
  );
}

/** Where each handle stands on a rectangle, in px of the picture. */
function handlePoint(rect: CropRect, grip: Exclude<CropGrip, 'move'>): { x: number; y: number } {
  const across = (low: string, high: string, from: number, length: number): number => {
    if (grip.includes(low)) {
      return from;
    }
    return grip.includes(high) ? from + length : from + length / 2;
  };
  return {
    x: across('w', 'e', rect.left, rect.width),
    y: across('n', 's', rect.top, rect.height),
  };
}

/** The handle of `rect` nearest `point` within `reach`, or none. */
function nearestHandle(
  rect: CropRect,
  point: { x: number; y: number },
  reach: number,
): CropGrip | undefined {
  let nearest: { grip: CropGrip; away: number } | undefined;
  for (const grip of CROP_HANDLES) {
    const at = handlePoint(rect, grip);
    const away = Math.hypot(point.x - at.x, point.y - at.y);
    if (away <= reach && (nearest === undefined || away < nearest.away)) {
      nearest = { grip, away };
    }
  }
  return nearest?.grip;
}

/** The letter of the side a line is: the near line of a row is north, of a column west. */
const SIDE_OF = { vertical: { low: 'n', high: 's' }, horizontal: { low: 'w', high: 'e' } } as const;

/** Which side line of `rect`, along one axis, `point` stands within `reach` of: `low` the near line, `high` the far one. */
function lineAt(
  point: number,
  from: number,
  length: number,
  reach: number,
): 'low' | 'high' | undefined {
  if (Math.abs(point - from) <= reach) {
    return 'low';
  }
  return Math.abs(point - (from + length)) <= reach ? 'high' : undefined;
}

/** Whether `value` lies on the span from `from` of `length`, `slack` either side. */
const within = (value: number, from: number, length: number, slack = 0): boolean =>
  value >= from - slack && value <= from + length + slack;

/** The side line of `rect` (or the two of a corner) `point` stands within `reach` of, or none. */
function sideAt(
  rect: CropRect,
  point: { x: number; y: number },
  reach: number,
): CropGrip | undefined {
  const row = within(point.x, rect.left, rect.width, reach)
    ? lineAt(point.y, rect.top, rect.height, reach)
    : undefined;
  const column = within(point.y, rect.top, rect.height, reach)
    ? lineAt(point.x, rect.left, rect.width, reach)
    : undefined;
  if (row === undefined && column === undefined) {
    return undefined;
  }
  const vertical = row === undefined ? '' : SIDE_OF.vertical[row];
  const horizontal = column === undefined ? '' : SIDE_OF.horizontal[column];
  return `${vertical}${horizontal}` as CropGrip;
}

/**
 * The part of `rect` a press at `point` grabs, `reach` px of the picture being how far from a handle still counts: the nearest handle
 * within reach (a corner before a side), else a side's line within reach, else the inside (`move`), else nothing.
 */
export function gripAt(
  rect: CropRect,
  point: { x: number; y: number },
  reach: number,
): CropGrip | undefined {
  const inside = within(point.x, rect.left, rect.width) && within(point.y, rect.top, rect.height);
  return (
    nearestHandle(rect, point, reach) ?? sideAt(rect, point, reach) ?? (inside ? 'move' : undefined)
  );
}
