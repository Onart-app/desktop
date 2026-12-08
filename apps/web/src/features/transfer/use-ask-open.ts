import { computed } from 'vue';

/**
 * The `open` of an ask's popover (`v-model:open`): an ask stands open as long as it is mounted, and the popover's own closing (Esc, a press
 * outside) asks the parent to end it through `close`. Call it in `setup`.
 */
export function useAskOpen(close: () => void) {
  return computed({
    get: () => true,
    set: (now: boolean) => {
      if (!now) {
        close();
      }
    },
  });
}
