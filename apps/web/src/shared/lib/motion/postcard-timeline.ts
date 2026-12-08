// The timeline of the postcard (the Onart O with pictures running through it): a pure function of time over a count of pictures. Every
// animated value is a track of keys [time, value, the curve that arrives at it]; `postcardFrame(t, count)` is what the component writes
// down. Units are the master O's own (36 x 36, its stroke 6 wide, the counter 24 inset 6).
import { cubicBezier } from './bezier.ts';
import { track, valueAt } from './track.ts';

/** A picture stays this long before the next comes, ms. */
export const POSTCARD_HOLD = 6000;
/** The move from one picture to the next, ms. */
export const POSTCARD_MOVE = 1400;
/** One picture's share of the loop, ms. */
export const POSTCARD_STEP = POSTCARD_HOLD + POSTCARD_MOVE;

/** The whole loop of `count` pictures, ms: every picture once; the last gives way to the first, so the loop has no seam. */
export const postcardLoop = (count: number): number => POSTCARD_STEP * count;

/** Every curve of the postcard, named by what it does; none is linear, one soft overshoot at most. */
const EASE = {
  /** A picture's slow drift while it stays: it rests slowly and arrives slowly. */
  drift: cubicBezier(0.45, 0, 0.55, 1),
  /** The next picture grows from the O's middle outward: an even sweep, easing into a light overshoot. */
  grow: cubicBezier(0.45, 0, 0.4, 1),
  /** The settle from the overshoot back onto the target. */
  land: cubicBezier(0.4, 0, 0.25, 1),
  /** The picture inside the growing O settles from a little larger, like a lens. */
  lens: cubicBezier(0.33, 0, 0.2, 1),
  /** The old picture steps back a little under the new one. */
  recede: cubicBezier(0.4, 0, 0.6, 1),
} as const;

/** The grow starts at the counter's edge (the counter is two thirds of the O) and overshoots a hair at the end of its sweep. */
const MOVE_TRACKS = {
  grow: track([0, 0.6], [1200, 1.02, EASE.grow], [POSTCARD_MOVE, 1, EASE.land]),
  lens: track([0, 1.14], [POSTCARD_MOVE, 1, EASE.lens]),
  recede: track([0, 1], [POSTCARD_MOVE, 0.92, EASE.recede]),
} as const;

/** One picture as drawn at a moment: which, its scale about the O's middle, how far it has flowed and how much of the O it fills. */
export interface PostcardLayer {
  /** The picture's place in the list the postcard turns through. */
  readonly index: number;
  /** The picture's scale about the O's middle. */
  readonly scale: number;
  /** How far the picture has flowed through its stay, 0 to 1: the picture turns it into its own move (a slow zoom out, a turn). */
  readonly drift: number;
  /** The share of the O's outer contour the picture fills: 1 is the whole O, less is the O grown from its middle, more is past its edge. */
  readonly grow: number;
}

/** What the postcard looks like at a moment: the layers bottom up. */
export interface PostcardFrame {
  readonly layers: readonly PostcardLayer[];
}

const round4 = (value: number): number => Math.round(value * 10000) / 10000;
/** A picture's flow over its whole stay (the move in, the hold, the move out): 0 to 1, eased in and out, so it never stands still. */
const driftAt = (since: number): number =>
  round4(EASE.drift(Math.min(1, since / (POSTCARD_STEP + POSTCARD_MOVE))));

/**
 * The postcard at `t` ms over `count` pictures (any `t`: it loops every {@link postcardLoop}). The same moment draws the same frame.
 * With `still` (reduced motion) it is the first picture, unmoved; with no pictures there is nothing to draw.
 */
export function postcardFrame(t: number, count: number, still = false): PostcardFrame {
  if (count < 1) {
    return { layers: [] };
  }
  if (still) {
    return { layers: [{ index: 0, scale: 1, drift: 0, grow: 1 }] };
  }
  const loop = postcardLoop(count);
  const at = ((t % loop) + loop) % loop;
  const current = Math.floor(at / POSTCARD_STEP);
  const next = (current + 1) % count;
  const local = at - current * POSTCARD_STEP;
  // the picture that came in during the previous step's move has drifted since that move began
  const since = local + POSTCARD_MOVE;
  if (local < POSTCARD_HOLD) {
    return { layers: [{ index: current, scale: 1, drift: driftAt(since), grow: 1 }] };
  }
  const moved = local - POSTCARD_HOLD;
  return {
    layers: [
      {
        index: current,
        scale: round4(valueAt(MOVE_TRACKS.recede, moved)),
        drift: driftAt(since),
        grow: 1,
      },
      {
        index: next,
        scale: round4(valueAt(MOVE_TRACKS.lens, moved)),
        drift: driftAt(moved),
        grow: round4(valueAt(MOVE_TRACKS.grow, moved)),
      },
    ],
  };
}
