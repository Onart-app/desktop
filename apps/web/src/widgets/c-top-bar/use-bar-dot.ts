import { onScopeDispose, ref, watch } from 'vue';

import { STAND_GRACE_MS } from './bar-dot.ts';

import type { BarDot } from './bar-dot.ts';
import type { Ref } from 'vue';

/**
 * The dot a bar icon draws, from the dot the data says now. Every state shows at once but one: `standing` (the blink) waits `graceMs`
 * and shows only if it still holds, and until then the dot stays as it was, so a job that has just started, or the next job taking the lane,
 * never blinks the icon. Call it in `setup` (its timer ends with the scope).
 */
export function useSettledDot(
  source: Readonly<Ref<BarDot>>,
  graceMs = STAND_GRACE_MS,
): Ref<BarDot> {
  const shown = ref<BarDot>(source.value === 'standing' ? null : source.value);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stop(): void {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  watch(
    source,
    (next) => {
      if (next !== 'standing') {
        stop();
        shown.value = next;
      } else if (timer === undefined && shown.value !== 'standing') {
        timer = setTimeout(() => {
          timer = undefined;
          shown.value = 'standing';
        }, graceMs);
      }
    },
    { immediate: true },
  );
  onScopeDispose(stop);
  return shown;
}
