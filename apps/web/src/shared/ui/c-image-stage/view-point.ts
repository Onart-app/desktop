import type { Point } from './zoom.ts';

/**
 * The view-relative point of a mouse event. A pane that mirrors the view (the comparison's second picture, laid out like the
 * first) is read as the view itself: its own corner is the origin there.
 */
export function pointIn(
  view: HTMLElement | null,
  mirror: HTMLElement | null,
  event: MouseEvent,
): Point {
  const onMirror = mirror !== null && event.target instanceof Node && mirror.contains(event.target);
  const rect = (onMirror ? mirror : view)?.getBoundingClientRect();
  return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
}

/** Whether an event began on a button inside the view (a chevron, «Назад»): the press is the button's, not the picture's. */
export const onButton = (event: Event): boolean =>
  event.target instanceof Element && event.target.closest('button') !== null;
