import { computed, ref } from 'vue';

import type { CIconButton } from '../../shared/ui/index.ts';
import type { ComputedRef, Ref } from 'vue';

/**
 * What a popover of the top bar hangs from: the bar's «⋯» (`anchorEl`, passed while its own icon is not in the bar, below
 * 1024 px) or else its own icon button (`button`, bound to the button's template ref).
 */
export function useBarAnchor(anchorEl: () => HTMLElement | null | undefined): {
  button: Ref<InstanceType<typeof CIconButton> | null>;
  anchor: ComputedRef<HTMLElement | null>;
} {
  const button = ref<InstanceType<typeof CIconButton> | null>(null);
  const anchor = computed(
    () => anchorEl() ?? (button.value?.$el as HTMLElement | undefined) ?? null,
  );
  return { button, anchor };
}
