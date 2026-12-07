/** A point on the screen or in a view, CSS px. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Two fingers' positions, in CSS px. */
export type Pair = readonly [Point, Point];

/** The two oldest fingers still down, in the order they came (the Map keeps insertion order). */
export function pairOf(fingers: ReadonlyMap<number, Point>): Pair | undefined {
  const [first, second] = [...fingers.values()];
  return first !== undefined && second !== undefined ? [first, second] : undefined;
}

/** The distance between the two fingers of a pair. */
export const spread = ([a, b]: Pair): number => Math.hypot(b.x - a.x, b.y - a.y);
