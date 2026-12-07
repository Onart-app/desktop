import { computed, ref } from 'vue';

import type { PressPoint } from './use-long-press.ts';

/**
 * The state of a list's context menu (a right click, the menu key or a long press on a row; `useMenuAsk` asks for it): whether it is open, where
 * it hangs, whether a finger opened it, and the row it is about. `ask` is what the row's `menu` event calls; `openId` is the row to keep
 * tinted while the menu is open, else null. The caller builds the entries from `id` and passes the rest to `c-menu`.
 */
export function useRowMenu() {
  const open = ref(false);
  const point = ref<PressPoint | null>(null);
  const byTouch = ref(false);
  const id = ref<string | null>(null);
  const openId = computed(() => (open.value ? id.value : null));

  function ask(row: string, at: PressPoint, touch: boolean): void {
    id.value = row;
    point.value = at;
    byTouch.value = touch;
    open.value = true;
  }

  return { open, point, byTouch, id, openId, ask };
}
