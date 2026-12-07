import { computed, onBeforeUnmount, ref } from 'vue';

import { confirmOpen } from './confirm-open.ts';

/** How many modal windows are mounted now. */
const mounted = ref(0);

/**
 * True while a modal window or a confirmation is open. A page that owns a top bar (route meta `topBar`) puts `inert` once, on
 * one wrapper around everything under the bar (`:inert="underModal || undefined"`), so focus, pointer and keys reach the bar and
 * the modal only: the bar is never covered or blocked. The app root makes any other page inert as a whole.
 */
export const underModal = computed(() => mounted.value > 0 || confirmOpen.value);

/**
 * Floating layers that live outside a modal window but belong to it (a section's menu, the top bar's popovers): a key pressed
 * inside one is its own, and the modal's guard for keys pressed outside the window lets it through.
 */
export const FLOATING_LAYERS = '[role="menu"], [role="dialog"], [role="alertdialog"]';

/**
 * Registers the calling modal while it is mounted (call it once in `setup`): the page behind it turns `inert` below its top bar.
 * A modal mixes `+modal-layer` into its root so it also starts at the bar's lower edge.
 */
export function useModalLayer(): void {
  mounted.value += 1;
  onBeforeUnmount(() => {
    mounted.value = Math.max(0, mounted.value - 1);
  });
}
