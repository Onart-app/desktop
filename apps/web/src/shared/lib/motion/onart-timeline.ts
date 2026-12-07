import { cubicBezier } from './bezier.ts';
import { endOf, track, valueAt } from './track.ts';

import type { Track } from './track.ts';

/*
 * The Onart intro's timeline: the toggle that becomes the O. Ported exactly from
 * the motion studio's `core.js`; the times, values and curves are its `timing.md`'s.
 * Geometry is in the master's own units (viewBox 0 0 112 36). `introFrame(t)` is a pure function of time.
 */

/**
 * Every curve of the intro. Each arrival has a small anticipation (a wind-up the other way), the main move landing softly
 * on one light overshoot and a calm settle onto the target; each segment has its own curve and each part its own throw.
 */
export const INTRO_EASE = {
  /** The cursor fades in: calm, soft start, long landing. */
  fadeIn: cubicBezier(0.33, 0, 0.15, 1),
  /** Each half of a blink (fall to 0, rise back): sine-like, never a hard on/off. */
  blink: cubicBezier(0.37, 0, 0.63, 1),
  /** Wind-up: leaves rest slowly and stops softly at its extreme, ready to push off. */
  windUp: cubicBezier(0.45, 0, 0.55, 1),
  /** The cursor opening into the track: a long, smooth push, decelerating into the overshoot. */
  open: cubicBezier(0.6, 0, 0.22, 1),
  /** The knob's growth (uniform scale): quick from nothing, easing into its overshoot. */
  grow: cubicBezier(0.3, 0, 0.15, 1),
  /** The knob's drift to the right as it grows, and its fade-in: a little later and softer than the growth. */
  drift: cubicBezier(0.38, 0, 0.2, 1),
  /** The switch: the lightest part, the snappiest throw. */
  flick: cubicBezier(0.55, 0, 0.15, 1),
  /** The roll-back: the body has more mass, a heavier take-off. */
  roll: cubicBezier(0.62, 0, 0.2, 1),
  /** «nart» dragged behind the body: a softer, trailing throw. */
  drag: cubicBezier(0.5, 0, 0.26, 1),
  /** The settle: from the overshoot's peak back onto the target, leaving it gently and landing without a stop. */
  land: cubicBezier(0.4, 0, 0.25, 1),
  /** «nart» fades in while it is dragged. */
  textIn: cubicBezier(0.35, 0, 0.25, 1),
  /** Option «dim track»: the track dims as it opens. */
  dim: cubicBezier(0.3, 0, 0.2, 1),
  /** Option «dim track»: the track lights up with the switch. */
  light: cubicBezier(0.25, 0, 0.05, 1),
} as const;

/** The intro's geometry in the master's units. */
export const INTRO_GEOMETRY = {
  /** The body's height = the master O. */
  height: 36,
  /** The cursor's width: a thin line with round ends (r = 1.25). */
  cursorWidth: 2.5,
  /** The «on» track, 1.75 : 1. */
  trackWidth: 63,
  /** The O's width. */
  oWidth: 36,
  /** The knob's inset = the O's frame. */
  pad: 6,
  /** The knob = the counter. */
  knob: 24,
  /** Option «dim track»: the track's opacity before the switch. */
  dim: 0.38,
  /** The knob's x when the toggle is on (travel 27). */
  knobOn: 63 - 6 - 24,
} as const;

const E = INTRO_EASE;
const G = INTRO_GEOMETRY;

/** The animated values of the intro: each a track of keys, `[time ms, value, curve that arrives at it]`. */
export const INTRO_TRACKS = {
  /** 2: the cursor fades in (100 -> 300), then blinks twice ({@link INTRO_BLINKS}). */
  cursorIn: track([100, 0], [300, 1, E.fadeIn]),
  /** 3: the cursor squeezes a hair (2.5 -> 2.2), opens to 63.7 (+1.1%), settles on 63. */
  widen: track(
    [1060, G.cursorWidth],
    [1130, 2.2, E.windUp],
    [1400, 63.7, E.open],
    [1500, G.trackWidth, E.land],
  ),
  /** 3: the knob (a hole) fades in from the cursor's side. */
  knobOpacity: track([1210, 0], [1440, 1, E.drift]),
  /** 3: the knob grows uniformly from its left edge, 0.45 -> 1.025 -> 1. */
  knobScale: track([1220, 0.45], [1420, 1.025, E.grow], [1510, 1, E.land]),
  /** 3: the knob's left edge only moves right while the track opens (3.5 -> 6.15), then settles back to 6. */
  knobLeft: track([1235, 3.5], [1450, 6.15, E.drift], [1530, G.pad, E.land]),
  /** 4: the knob winds up left (6 -> 5.5), flicks right to 33.9 (+3%), settles on 33. */
  toggle: track(
    [1560, G.pad],
    [1625, 5.5, E.windUp],
    [1810, 33.9, E.flick],
    [1900, G.knobOn, E.land],
  ),
  /** 5: the hit stretches the body a hair (63 -> 63.35), then it rolls back to 35.4 (-2%) and settles on 36. */
  roll: track(
    [1790, G.trackWidth],
    [1880, 63.35, E.windUp],
    [2180, 35.4, E.roll],
    [2290, G.oWidth, E.land],
  ),
  /** 6: «nart», one word (its offset from the master place), trails the roll, overshoots a little more, settles after it. */
  text: track(
    [1800, 27],
    [1890, 27.35, E.windUp],
    [1920, 27.35, E.windUp],
    [2240, -1.4, E.drag],
    [2380, 0, E.land],
  ),
  /** 6: «nart» fades in while it is dragged. */
  textOpacity: track([1930, 0], [2270, 1, E.textIn]),
} satisfies Record<string, Track>;

/** The two blinks of the cursor: `[start ms, duration ms]`. */
const INTRO_BLINKS: readonly (readonly [number, number])[] = [
  [360, 300],
  [740, 300],
];

/** Option «dim track»: when the track dims (`[start, duration]`) and when it lights up. */
const DIM_DOWN = [1060, 340] as const;
const DIM_UP = [1625, 185] as const;

/** The intro's length in ms: the last key of the roll and of «nart» (2380). */
export const INTRO_END = Math.max(endOf(INTRO_TRACKS.roll), endOf(INTRO_TRACKS.text));

/** What the intro looks like at one moment, in the master's units. */
export type IntroFrame =
  | { readonly final: true; readonly t: number }
  | {
      readonly final: false;
      readonly t: number;
      /** The body's opacity: the cursor's fade-in times the blinks (and the dim option). */
      readonly bodyOpacity: number;
      /** The body's width (its height is {@link INTRO_GEOMETRY}.height). */
      readonly w: number;
      readonly knobOpacity: number;
      readonly knobScale: number;
      /** The knob's left edge. */
      readonly knobX: number;
      /** «nart»'s offset from its master place. */
      readonly textDx: number;
      readonly textOpacity: number;
    };

/** Options of {@link introFrame}. */
export interface IntroOptions {
  /** The track dims as it opens and lights up with the switch (as the research suggested). */
  readonly dim?: boolean;
}

function progress(t: number, [start, length]: readonly [number, number]): number {
  const x = (t - start) / length;
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

/** A soft blink: fall (40%), stay off (20%), rise (40%); 1 outside it. */
function blink(t: number, [start, length]: readonly [number, number]): number {
  const x = t - start;
  const fall = length * 0.4;
  const hold = length * 0.2;
  if (x <= 0 || x >= length) {
    return 1;
  }
  if (x < fall) {
    return 1 - E.blink(x / fall);
  }
  if (x < fall + hold) {
    return 0;
  }
  return E.blink((x - fall - hold) / fall);
}

/** The intro at `t` ms: a pure function of time (`final` from {@link INTRO_END} on). */
export function introFrame(t: number, options: IntroOptions = {}): IntroFrame {
  if (t >= INTRO_END) {
    return { t: INTRO_END, final: true };
  }
  const at = (name: keyof typeof INTRO_TRACKS): number => valueAt(INTRO_TRACKS[name], t);
  let bodyOpacity = at('cursorIn');
  for (const segment of INTRO_BLINKS) {
    bodyOpacity *= blink(t, segment);
  }
  if (options.dim === true) {
    bodyOpacity *=
      1 - (1 - G.dim) * E.dim(progress(t, DIM_DOWN)) + (1 - G.dim) * E.light(progress(t, DIM_UP));
  }
  const rolling = t >= INTRO_TRACKS.roll.start.t;
  const w = rolling ? at('roll') : at('widen');
  // the knob keeps its own switch motion and rides the body's right end once the body moves
  const knobX =
    t < INTRO_TRACKS.toggle.start.t
      ? at('knobLeft')
      : at('toggle') + (rolling ? w - G.trackWidth : 0);
  return {
    t,
    final: false,
    bodyOpacity,
    w,
    knobOpacity: at('knobOpacity'),
    knobScale: at('knobScale'),
    knobX,
    textDx: at('text'),
    textOpacity: at('textOpacity'),
  };
}
