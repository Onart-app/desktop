// Where a cover's picture stands on its page, and the rule that it always covers the page: the picture is the page's own box (cropped to
// fill it), scaled about the middle, turned a little and moved a little, and the scale never goes below the least that covers the page
// whatever the turn and the move. So no edge of a picture and no gap is ever seen.
import type { CoverLayer } from './cover-timeline.ts';

/** The page's box, px. */
export interface CoverBox {
  readonly width: number;
  readonly height: number;
}

/** The largest light rotation, degrees. */
const COVER_TURN = 1.2;
/** The largest move of the drift, as a share of the page's width (on each axis). */
const COVER_SHIFT = 0.03;
/** How much larger than its least size a picture grows over its life: 0.14 is a seventh. */
const COVER_ZOOM = 0.14;
/** Room kept past the page's edge, px, so no antialiased hair of the page shows at it. */
const MARGIN = 1;

/** A picture's place: its scale, its turn in degrees and its move in px, all about the page's middle. */
export interface CoverPlace {
  readonly scale: number;
  readonly turn: number;
  readonly x: number;
  readonly y: number;
}

/** The largest `|a cos t + b sin t|` for `t` within -limit to limit (radians): at an end of the range or where the curve peaks. */
function peak(a: number, b: number, limit: number): number {
  const at = (t: number): number => Math.abs(a * Math.cos(t) + b * Math.sin(t));
  const stationary = [Math.atan2(b, a), Math.atan2(-b, -a)].filter((t) => Math.abs(t) <= limit);
  return Math.max(at(-limit), at(limit), ...stationary.map(at));
}

/**
 * The least scale at which a picture the size of `box`, scaled about its middle, turned by up to `turn` degrees either way and moved by up
 * to `shiftX` and `shiftY` px either way, still covers the box (with a px of room). The page's corners are carried back into the picture's
 * own frame at the worst turn and the worst move, and each must lie inside the picture's half sizes.
 */
function coverScale(box: CoverBox, turn: number, shiftX: number, shiftY: number): number {
  const limit = (turn * Math.PI) / 180;
  const halfW = box.width / 2;
  const halfH = box.height / 2;
  let least = 1;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const mx of [-1, 1]) {
        for (const my of [-1, 1]) {
          const px = sx * (halfW + MARGIN) - mx * shiftX;
          const py = sy * (halfH + MARGIN) - my * shiftY;
          // the corner in the picture's frame: x = px cos + py sin, y = -px sin + py cos
          least = Math.max(least, peak(px, py, limit) / halfW, peak(py, -px, limit) / halfH);
        }
      }
    }
  }
  return least;
}

/** The least scale of a `box` for the cover's own largest turn and move: a picture never goes below it. */
export const coverFloor = (box: CoverBox): number =>
  coverScale(box, COVER_TURN, COVER_SHIFT * box.width, COVER_SHIFT * box.width);

/** Where `layer` stands on a page of `box`: never below {@link coverFloor}, so it covers the page at every moment. */
export function coverPlace(layer: CoverLayer, box: CoverBox): CoverPlace {
  const shift = COVER_SHIFT * box.width;
  return {
    scale: coverFloor(box) * (1 + COVER_ZOOM * layer.zoom),
    turn: layer.turn * COVER_TURN,
    x: layer.x * shift,
    y: layer.y * shift,
  };
}
