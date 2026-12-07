<script setup lang="ts">
import { ref } from 'vue';

/**
 * `<c-bar-popover-body title>…</c-bar-popover-body>` — what the top bar's list popovers (the action history, the notifications) put
 * inside their `c-popover`: the keyed root (`data-popover-keys`, focusable, so the panel opens its focus here) and the head, the title
 * with one trailing slot at the right edge (a «Очистити», a «Застосувати»); the default slot is the body under the head. On the phone's sheet
 * the head stands on the 16 px gutter of the bar and the pages, with one hairline under it across the sheet, so the sheets opened from the bar read as one family. The owner sets
 * `data-testid` and `@keydown` on it (they fall through to the root) and reads `root` to walk the rows and to give the focus back.
 */
defineProps<{
  /** The head's words. */
  title: string;
}>();
defineSlots<{
  /** The one control at the head's right edge. */
  trailing?: () => unknown;
  /** What stands under the head. */
  default?: () => unknown;
}>();

const root = ref<HTMLElement | null>(null);
defineExpose({ root });
</script>

<template>
  <div ref="root" class="c-bar-popover-body" tabindex="-1" data-popover-keys>
    <header class="c-bar-popover-body__head">
      <h2 class="c-bar-popover-body__title">{{ title }}</h2>
      <slot name="trailing" />
    </header>
    <slot />
  </div>
</template>

<style lang="sass" scoped>
// the head stays; only the list scrolls inside the panel's own max height
.c-bar-popover-body
  +top-bar-popover

// the title takes the room, the trailing control stands at the right edge
.c-bar-popover-body__head
  +top-bar-popover(head)
  min-height: size(icon-btn)
  +top-bar-popover(head-rule)

.c-bar-popover-body__title
  +top-bar-popover(head-title)
</style>
