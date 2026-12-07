import { onBeforeUnmount, onMounted } from 'vue';

import { pairOf, spread } from '../../shared/lib/index.ts';

import type { Point } from '../../shared/lib/index.ts';
import type { Ref } from 'vue';

/** The fingers must spread or close by this factor before the rows step once. */
export const PINCH_STEP_RATIO = 1.3;

/**
 * The step a pinch asks for: `1` (taller rows) when the fingers have spread to `PINCH_STEP_RATIO` times their distance
 * at `start`, `-1` (smaller rows) when they have closed to its reciprocal, else `0`. A zero or unknown `start` asks for nothing.
 */
export function pinchStep(start: number, now: number): 1 | -1 | 0 {
  if (start <= 0 || now <= 0) {
    return 0;
  }
  if (now >= start * PINCH_STEP_RATIO) {
    return 1;
  }
  return now <= start / PINCH_STEP_RATIO ? -1 : 0;
}

/**
 * A pinch on `el` steps the gallery's row height: every time two fingers spread or close by
 * `PINCH_STEP_RATIO` of the distance they had (from the start of the pinch, or the last step) `onStep` gets `1` or `-1`
 * and the distance is taken again. It reads touch events, not pointer events: a first finger that moves before the second
 * lands makes the browser pan (`touch-action: pan-y`) and cancels that finger's pointer, which would drop the pinch, while
 * the touch events go on. The mouse is no touch (it has the slider and the «+» / «−» keys). The element needs
 * `touch-action: pan-y` so the browser leaves the pinch to the page.
 */
export function usePinchRows(
  el: Ref<HTMLElement | null>,
  onStep: (direction: 1 | -1) => void,
): void {
  let start = 0;

  const distance = (event: TouchEvent): number => {
    const fingers = new Map<number, Point>(
      Array.from(event.touches, (one) => [one.identifier, { x: one.clientX, y: one.clientY }]),
    );
    const pair = pairOf(fingers);
    return pair === undefined ? 0 : spread(pair);
  };
  const begin = (event: TouchEvent): void => {
    start = event.touches.length === 2 ? distance(event) : 0;
  };
  const move = (event: TouchEvent): void => {
    if (event.touches.length !== 2) {
      return;
    }
    const now = distance(event);
    const direction = pinchStep(start, now);
    if (direction !== 0) {
      start = now;
      onStep(direction);
    }
  };

  onMounted(() => {
    el.value?.addEventListener('touchstart', begin, { passive: true });
    el.value?.addEventListener('touchmove', move, { passive: true });
    el.value?.addEventListener('touchend', begin, { passive: true });
    el.value?.addEventListener('touchcancel', begin, { passive: true });
  });
  onBeforeUnmount(() => {
    el.value?.removeEventListener('touchstart', begin);
    el.value?.removeEventListener('touchmove', move);
    el.value?.removeEventListener('touchend', begin);
    el.value?.removeEventListener('touchcancel', begin);
    start = 0;
  });
}
