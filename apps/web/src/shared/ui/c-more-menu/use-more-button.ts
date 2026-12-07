import { computed, ref } from 'vue';

import type CIconButton from '../c-icon-button/index.vue';

/**
 * The state of a «Ще» button that opens something (`c-more-menu`'s menu, the phone's sheet of the top bar): whether it is `open`, the button's
 * own ref (`button`, bound to the `c-icon-button`) and its element (`anchor`), what the opened layer hangs from and gives the focus back to.
 */
export function useMoreButton() {
  const open = ref(false);
  const button = ref<InstanceType<typeof CIconButton> | null>(null);
  const anchor = computed(() => (button.value?.$el as HTMLElement | undefined) ?? null);
  return { open, button, anchor };
}
