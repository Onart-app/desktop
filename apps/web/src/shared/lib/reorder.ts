import { clamp } from './math.ts';

/**
 * `items` with the one at `from` moved to place `to` (the others keep their order and close the gap). `to` is clamped
 * to the first and last place, so a drag past the row's ends lands on the end; a `from` that is not a place of the list changes
 * nothing. A new array, the given one untouched.
 */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const out = [...items];
  if (!Number.isInteger(from) || from < 0 || from >= out.length) {
    return out;
  }
  const moved = out.splice(from, 1);
  out.splice(clamp(Math.round(to), 0, out.length), 0, ...moved);
  return out;
}
