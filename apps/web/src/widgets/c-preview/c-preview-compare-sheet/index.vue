<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/**
 * `<c-preview-compare-sheet :open @update:open>` + the comparison's panel in its slot — the phone's info sheet in a comparison:
 * the same two columns as the desktop's side panel (`c-preview-compare`) in a bottom sheet over a scrim; a press on the scrim closes it.
 * Closed it waits below the screen and is inert. The route owns `open` (the viewer's `info`), so Back closes the sheet before the comparison.
 */
defineProps<{
  open: boolean;
}>();
const emit = defineEmits<{
  'update:open': [open: boolean];
}>();
</script>

<template>
  <div
    class="c-preview-compare-sheet__scrim"
    :class="{ 'c-preview-compare-sheet__scrim_shown': open }"
    data-testid="preview-scrim"
    @click="emit('update:open', false)"
  />
  <section
    class="c-preview-compare-sheet"
    :class="{ 'c-preview-compare-sheet_open': open }"
    :aria-label="t().info"
    :aria-hidden="!open"
    :inert="!open"
    data-testid="preview-sheet"
  >
    <slot />
  </section>
</template>

<style lang="sass" scoped>
.c-preview-compare-sheet__scrim
  +sheet-scrim
  opacity: 0
  pointer-events: none
  +glide(opacity)

.c-preview-compare-sheet__scrim_shown
  opacity: 1
  pointer-events: auto

.c-preview-compare-sheet
  --sheet-base: 100%
  position: fixed
  z-index: z(menu)
  display: flex
  flex-direction: column
  +menu-surface
  +sheet
  transform: translate3d(0, var(--sheet-base), 0)
  +glide(transform)

.c-preview-compare-sheet_open
  --sheet-base: 0%
</style>
