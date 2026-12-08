import { onBeforeUnmount, onMounted, ref } from 'vue';

import type { Ref } from 'vue';

/** The longest step one frame may add, ms: a window coming back from hiding, or a stalled frame, takes one step, not the whole gap. */
const MAX_STEP = 100;

/**
 * A clock that plays while its owner is mounted and the window is visible: `now` is the ms played since it started, advanced each
 * animation frame. It stops when the owner unmounts or the window is hidden (and takes up where it left off when shown again), and with
 * `still` (reduced motion) it never starts, so `now` stays 0.
 */
export function usePlayClock(still: boolean): { readonly now: Readonly<Ref<number>> } {
  const now = ref(0);
  let handle = 0;
  let last: number | null = null;

  const tick = (stamp: number): void => {
    now.value += last === null ? 0 : Math.min(stamp - last, MAX_STEP);
    last = stamp;
    handle = requestAnimationFrame(tick);
  };
  const stop = (): void => {
    cancelAnimationFrame(handle);
    handle = 0;
    last = null;
  };
  const sync = (): void => {
    stop();
    if (!document.hidden) {
      handle = requestAnimationFrame(tick);
    }
  };

  onMounted(() => {
    if (!still) {
      sync();
      document.addEventListener('visibilitychange', sync);
    }
  });
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', sync);
    stop();
  });
  return { now };
}
