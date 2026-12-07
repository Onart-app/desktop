import { onBeforeUnmount, ref, watch } from 'vue';

import type { Ref } from 'vue';

/** How often the seconds of a running LLM call are redrawn, in ms. */
const TICK_MS = 1000;

/**
 * The time now in ms, redrawn once a second while `active` is true (the queue popover shows the seconds of a running call
 * to the local LLM and the spell's estimate only while it is open); it stands still otherwise. The timer stops with the component.
 */
export function useTicker(active: Readonly<Ref<boolean>>): Readonly<Ref<number>> {
  const nowMs = ref(Date.now());
  let ticker: ReturnType<typeof setInterval> | undefined;
  function stop(): void {
    clearInterval(ticker);
    ticker = undefined;
  }
  watch(
    active,
    (on) => {
      stop();
      if (on) {
        nowMs.value = Date.now();
        ticker = setInterval(() => {
          nowMs.value = Date.now();
        }, TICK_MS);
      }
    },
    { immediate: true },
  );
  onBeforeUnmount(stop);
  return nowMs;
}
