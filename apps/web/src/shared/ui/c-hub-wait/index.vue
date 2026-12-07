<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import CProgress from '../c-progress/index.vue';

/**
 * `<c-hub-wait text="Отримання списку" />` — what a catalog says while it waits on the network: the running bar the menus use
 * (`c-progress` with no value) centred in the page, and above it, when there is one, a short line saying what is on its way. With no `text` it is the bar alone (the next page
 * at a list's end). The bar is the wait's one sign: no «…», no note at a corner. The parent places it; the root is a `status`, so the line is announced.
 * Attributes such as `data-testid` land on the root.
 */
defineProps<{
  /** What is on its way («Отримання списку»); none leaves the bar alone. */
  text?: string | undefined;
}>();
</script>

<template>
  <div class="c-hub-wait" role="status">
    <span v-if="text" class="c-hub-wait__text">{{ text }}</span>
    <c-progress
      class="c-hub-wait__bar"
      :value="null"
      :label="text ?? w().web.shared.ui.hub.waitDefault"
    />
  </div>
</template>

<style lang="sass" scoped>
// centred in its area, the line over the bar
.c-hub-wait
  display: flex
  flex: 1
  flex-direction: column
  align-items: center
  justify-content: center
  gap: space(3)
  padding: space(10) space(4)
  text-align: center

.c-hub-wait__text
  +text(body, 3)

// a short bar: as wide as the line above it, never the page
.c-hub-wait__bar
  width: size(slider-compact-w)
</style>
