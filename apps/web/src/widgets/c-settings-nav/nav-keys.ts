import { arrowOf } from '../../shared/lib/index.ts';

/** The part of a keyboard event the section list reads. */
export interface NavKeyEvent {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** How far ↓ (1) or ↑ (-1) moves along the list; 0 for any other press, and for an arrow with a modifier. */
export function navStep(event: NavKeyEvent): -1 | 0 | 1 {
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
    return 0;
  }
  const arrow = arrowOf(event);
  return arrow === 'down' ? 1 : arrow === 'up' ? -1 : 0;
}

/** The index a step lands on from `index` (-1: none focused yet) in a list of `count` rows; it stops at the ends. */
export function stepTo(count: number, index: number, step: -1 | 1): number {
  return Math.min(count - 1, Math.max(0, index + step));
}
