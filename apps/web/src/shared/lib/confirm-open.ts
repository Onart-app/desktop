import { computed, onScopeDispose, ref, watch } from 'vue';

const open = ref(0);

/** Whether any confirmation is open now: the page and the settings window behind it are made `inert`, so focus cannot leave the dialog. */
export const confirmOpen = computed(() => open.value > 0);

/**
 * Counts the confirmation that owns the calling scope while `shown` is true (`c-confirm` calls it once): `confirmOpen` holds as long as
 * one is open, and a dialog that goes away open (its host unmounts) is not left counted.
 */
export function useConfirmOpen(shown: () => boolean): void {
  let counted = false;
  const set = (now: boolean): void => {
    if (now !== counted) {
      counted = now;
      open.value += now ? 1 : -1;
    }
  };
  watch(shown, set, { immediate: true });
  onScopeDispose(() => {
    set(false);
  });
}
