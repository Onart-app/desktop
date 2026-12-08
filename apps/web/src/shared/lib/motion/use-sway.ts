import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

import type { Ref } from 'vue';

/** A sway: how far from the middle on each axis, -1 to 1. */
export interface Sway {
  readonly x: number;
  readonly y: number;
}

/** One turn of the slow orbit that stands in for a pointer, ms. */
export const SWAY_ORBIT = 24000;
/** How fast the sway chases its target, ms: the time in which it closes about two thirds of the gap. */
const CHASE = 270;

const round4 = (value: number): number => Math.round(value * 10000) / 10000;
const clamp = (value: number): number => Math.max(-1, Math.min(1, value));

/** The orbit at `t` ms: x swings the whole way, y a flatter swing, so it reads as a drift and not a circle. */
export const swayOrbit = (t: number): Sway => {
  const turn = (2 * Math.PI * t) / SWAY_ORBIT;
  return { x: round4(Math.sin(turn)), y: round4(0.6 * Math.cos(turn)) };
};

/** `current` moved toward `target` over `dt` ms by a time-based ease: the same distance in the same time at any frame rate. */
export const chase = (current: Sway, target: Sway, dt: number): Sway => {
  const share = 1 - Math.exp(-dt / CHASE);
  return {
    x: current.x + (target.x - current.x) * share,
    y: current.y + (target.y - current.y) * share,
  };
};

/**
 * A sway for a picture that moves against its page: led by a mouse pointer over the window (its place in the window, -1 to 1), else by a
 * slow orbit of `now`; it chases its target by a time-based ease, so a pointer's arrival and leave stay smooth. `now` is the clock's ms;
 * with `still` (reduced motion) it stays at the middle and listens to nothing.
 */
export function useSway(now: Readonly<Ref<number>>, still: boolean): Readonly<Ref<Sway>> {
  const sway = ref<Sway>({ x: 0, y: 0 });
  let pointer: Sway | null = null;

  const onMove = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') {
      pointer = {
        x: clamp((event.clientX / innerWidth) * 2 - 1),
        y: clamp((event.clientY / innerHeight) * 2 - 1),
      };
    }
  };
  const onLeave = (): void => {
    pointer = null;
  };

  if (!still) {
    watch(now, (to, from) => {
      sway.value = chase(sway.value, pointer ?? swayOrbit(to), to - from);
    });
  }
  onMounted(() => {
    if (!still) {
      addEventListener('pointermove', onMove);
      document.documentElement.addEventListener('pointerleave', onLeave);
    }
  });
  onBeforeUnmount(() => {
    removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
  });
  return sway;
}
