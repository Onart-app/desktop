<script setup lang="ts">
import { useDragBadge } from '../../lib/index.ts';
import CDragBadge from '../c-drag-badge/index.vue';

/**
 * `<c-drag-badge-host />` — mounted once in the app shell: while the pointer carries frames (`startCarry`) it
 * draws the `c-drag-badge` with its bottom-right corner at the pointer's tip, so the bubble sits up and to the left and
 * never under the cursor's own arrow. It follows the carry (`useDragBadge`), in the Electron shell too, takes no
 * room and no clicks, and does not animate, so reduced motion changes nothing. It never shows for files from Explorer, and
 * ends when the carry is handed to the shell's OS drag (whose icon is the same bubble).
 */
const { count, at, shown } = useDragBadge();
</script>

<template>
  <div
    v-if="shown"
    class="c-drag-badge-host"
    :style="{ '--drag-x': `${at.x}px`, '--drag-y': `${at.y}px` }"
  >
    <c-drag-badge :count="count" />
  </div>
</template>

<style lang="sass" scoped>
.c-drag-badge-host
  position: fixed
  top: 0
  left: 0
  z-index: z(drag)
  transform: translate(var(--drag-x), var(--drag-y)) translate(-100%, -100%)
  pointer-events: none
</style>
