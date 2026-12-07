/** Two taps this close in time (ms) and place (px) are a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;

/** A finished tap, for double-tap detection (`t` in ms, the place in client px). */
export interface Tap {
  t: number;
  x: number;
  y: number;
}

/** Whether `next` follows `previous` closely enough, in time and place, to make a double tap. */
export function isDoubleTap(previous: Tap | null, next: Tap): boolean {
  return (
    previous !== null &&
    next.t - previous.t <= DOUBLE_TAP_MS &&
    Math.hypot(next.x - previous.x, next.y - previous.y) <= DOUBLE_TAP_PX
  );
}
