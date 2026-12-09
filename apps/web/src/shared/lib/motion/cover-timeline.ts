// The timeline of a cover: pictures that float in and cross-fade, as a pure function of time over a count of pictures. Every animated
// value is a track of keys [time, value, the curve that arrives at it]; `coverFrame(t, count)` is what the component writes down. The
// frame says how far each value has gone (zoom 0 to 1, drift and turn -1 to 1); `cover-place.ts` turns that into a place that always covers.
import { cubicBezier } from './bezier.ts';
import { track, valueAt } from './track.ts';

/** A picture stands this long before the next begins to fade in, ms. */
export const COVER_HOLD = 6000;
/** The cross-fade from one picture to the next, ms. */
export const COVER_FADE = 1400;
/** One picture's share of the loop, ms. */
export const COVER_STEP = COVER_HOLD + COVER_FADE;
/** A picture floats in this long (a slow scale up from the middle), ms. */
export const COVER_FLOAT = 2000;
/** A picture lives from its first moment to the moment the next one has fully faded in over it, ms. */
const LIFE = COVER_STEP + COVER_FADE;
/** One slow turn of a picture's drift and of its light rotation, ms: unequal, so the two never fall into step. */
const DRIFT_PERIOD = 19000;
const TURN_PERIOD = 29000;
/** The share of the zoom's range the float-in covers; the slow drift carries the rest. */
const FLOAT_SHARE = 0.7;
/** The golden angle, rad: each picture starts its drift at another place of the orbit. */
const GOLDEN = 2.399963;

/** Every curve of the cover, named by what it does; none is linear and none overshoots. */
const EASE = {
  /** The float-in: it leaves the middle slowly and settles into the drift. */
  float: cubicBezier(0.25, 0.1, 0.25, 1),
  /** The rest of the scale up: an even, slow rise. */
  drift: cubicBezier(0.4, 0, 0.6, 1),
  /** The incoming picture's opacity. */
  fade: cubicBezier(0.4, 0, 0.2, 1),
} as const;

const ZOOM = track([0, 0], [COVER_FLOAT, FLOAT_SHARE, EASE.float], [LIFE, 1, EASE.drift]);
const FADE = track([0, 0], [COVER_FADE, 1, EASE.fade]);

/** One picture as drawn at a moment. */
export interface CoverLayer {
  /** How many pictures have come before it since the window opened: a picture's identity while it lives. */
  readonly order: number;
  /** The picture's place in the list the cover turns through. */
  readonly index: number;
  /** How opaque it is, 0 to 1: the incoming picture fades in over the one that stands. */
  readonly opacity: number;
  /** How far the scale up has gone, 0 (the picture's least size) to 1. */
  readonly zoom: number;
  /** The slow drift's place, -1 to 1 on each axis. */
  readonly x: number;
  readonly y: number;
  /** The light rotation, -1 to 1 of the largest turn. */
  readonly turn: number;
}

/** What the cover looks like at a moment: the layers bottom up. */
export interface CoverFrame {
  readonly layers: readonly CoverLayer[];
}

/** The first picture unmoved: what reduced motion shows, and what a bitmap of the cover draws. */
export const COVER_STILL: CoverLayer = {
  order: 0,
  index: 0,
  opacity: 1,
  zoom: 0,
  x: 0,
  y: 0,
  turn: 0,
};

const round4 = (value: number): number => Math.round(value * 10000) / 10000;

/** A picture's values `age` ms after its first moment; `fading` is whether it came in by a cross-fade. */
function layerAt(order: number, count: number, age: number, fading: boolean): CoverLayer {
  const phase = order * GOLDEN;
  const orbit = (period: number, shift: number): number =>
    Math.sin((2 * Math.PI * age) / period + phase * shift);
  // the first picture starts at the middle of its orbit (as the still one stands); the rest start where their phase puts them
  const start = order === 0 ? 0 : 1;
  return {
    order,
    index: order % count,
    opacity: fading ? round4(valueAt(FADE, age)) : 1,
    zoom: round4(valueAt(ZOOM, age)),
    x: round4(orbit(DRIFT_PERIOD, start)),
    y: round4(orbit(DRIFT_PERIOD * 1.3, start * 1.7)),
    turn: round4(orbit(TURN_PERIOD, start * 0.6)),
  };
}

/**
 * The cover at `t` ms over `count` pictures (the same moment draws the same frame; the first picture floats in from `t` 0, so a window
 * opens on it). Each next picture fades in over the one that stands, scaling up as it comes, and the loop turns through the list again
 * with no end. With `still` (reduced motion) it is the first picture, unmoved; with no pictures there is nothing to draw.
 */
export function coverFrame(t: number, count: number, still = false): CoverFrame {
  if (count < 1) {
    return { layers: [] };
  }
  if (still) {
    return { layers: [COVER_STILL] };
  }
  const at = Math.max(0, t);
  // the newest picture begins its fade `COVER_FADE` before its step's start
  const order = Math.floor((at + COVER_FADE) / COVER_STEP);
  const began = order === 0 ? 0 : order * COVER_STEP - COVER_FADE;
  const age = at - began;
  const newest = layerAt(order, count, age, order > 0);
  if (order === 0 || age >= COVER_FADE) {
    return { layers: [newest] };
  }
  const before = (order - 1) * COVER_STEP - COVER_FADE;
  return { layers: [layerAt(order - 1, count, at - Math.max(0, before), order > 1), newest] };
}
