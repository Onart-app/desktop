import { ref } from 'vue';

import type { FrameId } from '@onart/contracts';
import type { PressPoint } from '../../shared/lib/index.ts';

/** What a frame row's second menu was asked for: the frames and where it hangs, fixed when it was asked (the selection may change under an open menu). */
interface AskedMenu {
  readonly ids: readonly FrameId[];
  readonly anchor: PressPoint | HTMLElement;
  readonly byTouch: boolean;
}

/**
 * The second menu of a frame row that opens one («Збільшити…»: ×2, ×4, a typed long side; «Той самий кадр на іншій моделі»: the models): `ask`
 * opens it at a point or under a button for some frames; `asked` and `open` are what the menu's component takes (the whole return). Call it in `setup`.
 */
export function useMenuAsk() {
  const asked = ref<AskedMenu | null>(null);
  const open = ref(false);
  return {
    asked,
    open,
    /** Opens or closes the menu (the menu's own close, or a choice that ran). */
    setOpen(value: boolean): void {
      open.value = value;
    },
    /** Opens the menu for `ids`. */
    ask(ids: readonly FrameId[], anchor: PressPoint | HTMLElement, byTouch: boolean): void {
      asked.value = { ids: [...ids], anchor, byTouch };
      open.value = true;
    },
  };
}

/** What `useMenuAsk` returns: the second menu's component takes it whole. */
export type MenuAsk = ReturnType<typeof useMenuAsk>;
