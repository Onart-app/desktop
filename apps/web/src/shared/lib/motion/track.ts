import type { Easing } from './bezier.ts';

/** A moment of a track: a time in ms and the value the part has then. */
export interface Point {
  readonly t: number;
  readonly v: number;
}

/** A key a part arrives at: its time, its value and the curve of the stretch that ends here. */
export interface Arrival extends Point {
  readonly ease: Easing;
}

/** One animated value over time: a start and the keys it arrives at, in order, each stretch on its own curve. */
export interface Track {
  readonly start: Point;
  readonly arrivals: readonly Arrival[];
}

/** Builds a {@link Track}: `track([100, 0], [300, 1, fadeIn])`. */
export function track(
  start: readonly [t: number, v: number],
  ...arrivals: readonly (readonly [t: number, v: number, ease: Easing])[]
): Track {
  return {
    start: { t: start[0], v: start[1] },
    arrivals: arrivals.map(([t, v, ease]) => ({ t, v, ease })),
  };
}

/** The value of `track` at `t` ms: held before the start and after the last key, eased between two keys. */
export function valueAt(track: Track, t: number): number {
  let from: Point = track.start;
  if (t <= from.t) {
    return from.v;
  }
  for (const to of track.arrivals) {
    if (t < to.t) {
      return from.v + (to.v - from.v) * to.ease((t - from.t) / (to.t - from.t));
    }
    from = to;
  }
  return from.v;
}

/** The time of the track's last key. */
export function endOf(track: Track): number {
  return (track.arrivals.at(-1) ?? track.start).t;
}
