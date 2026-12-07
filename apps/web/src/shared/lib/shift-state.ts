import { computed, ref } from 'vue';

import type { ComputedRef } from 'vue';

/** The events that carry a modifier's state: a key, the pointer moving or pressing, a right click (which may open a menu with it down) and a click. */
const FOLLOWED = [
  'keydown',
  'keyup',
  'pointermove',
  'pointerdown',
  'contextmenu',
  'click',
] as const;

/**
 * The one reader of a held modifier: a state fed by capture listeners on `window` (key, pointer, right click, click and blur), installed by the
 * first reader and living as long as the page. Returns the function that hands the state out.
 */
function modifierHeld(modifier: 'shiftKey' | 'altKey'): () => ComputedRef<boolean> {
  const held = ref(false);
  const view = computed(() => held.value);
  let installed = false;

  function follow(event: Event): void {
    if (event instanceof KeyboardEvent || event instanceof MouseEvent) {
      held.value = event[modifier];
    }
  }

  return () => {
    if (!installed) {
      installed = true;
      for (const name of FOLLOWED) {
        window.addEventListener(name, follow, true);
      }
      // the window lost the keys: a modifier released elsewhere is never seen, so it is let go
      window.addEventListener('blur', () => {
        held.value = false;
      });
    }
    return view;
  };
}

/**
 * The one Shift of the SPA: a menu that opens with Shift already down, a row released over, and an Enter with Shift held all read
 * the same fact. Call it in `setup` (or in a pure view's caller); read `.value` where the answer is needed.
 */
export const useShiftHeld = modifierHeld('shiftKey');

/** The one Alt (Option on a Mac) of the SPA, followed as Shift is: the area mode turns the brush the other way while it is held. */
export const useAltHeld = modifierHeld('altKey');
