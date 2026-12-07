import { computed, onBeforeUnmount, ref } from 'vue';

import { useShiftHeld } from '../../shared/lib/index.ts';

/**
 * The pointer on a gallery tile: whether it is `over` the tile, and whether Shift is held meanwhile (`whole`, the
 * SPA's one Shift), so the tile's hint shows the whole prompt then. `onHover` is told each change (once; also when the tile
 * unmounts under the pointer). Call it in `setup`; `setOver(true)` on mouse enter, `setOver(false)` on leave.
 */
export function useTileHover(onHover: (over: boolean) => void) {
  const over = ref(false);
  const shift = useShiftHeld();
  const whole = computed(() => over.value && shift.value);
  function setOver(value: boolean): void {
    if (over.value === value) {
      return;
    }
    over.value = value;
    onHover(value);
  }
  onBeforeUnmount(() => {
    setOver(false);
  });
  return { over, whole, setOver };
}
