<script setup lang="ts">
import CIcon from '../icons/c-icon/index.vue';

import type { IconName } from '../icons/registry.ts';

/**
 * `<c-drag-badge :count="3" />` — the badge a drag of frames carries beside the pointer:
 * a bubble on the floating bars' surface with the `image` icon and, when more than one frame
 * goes, their number. Round on every corner but the bottom-right one, which is square: that corner is the
 * one at the pointer's tip. One frame is a 32 × 32 square with the icon 6 px from every side; the count adds room on the right only. It takes no place of its own; `c-drag-badge-host` puts it under the pointer and
 * the /kit page shows it at rest. In the Electron shell the OS drag carries the same bubble as a PNG
 * (`public/icons/drag-badge@2x.png`, drawn by `scripts/draw-drag-icon.ts`): keep the two in step.
 */
withDefaults(
  defineProps<{
    /** How many frames are carried; the number shows above one. */
    count?: number | undefined;
    /** What is carried, where it is not frames (the area mode's kind icons). */
    icon?: IconName;
  }>(),
  { count: undefined, icon: 'image' },
);
</script>

<template>
  <div
    class="c-drag-badge"
    :class="{ 'c-drag-badge_count': count !== undefined && count > 1 }"
    aria-hidden="true"
  >
    <c-icon :name="icon" />
    <span v-if="count !== undefined && count > 1" class="c-drag-badge__count">{{ count }}</span>
  </div>
</template>

<style lang="sass" scoped>
.c-drag-badge
  display: inline-flex
  align-items: center
  justify-content: center
  gap: space(1)
  min-width: size(control-sm)
  height: size(control-sm)
  padding: 0 space(2)
  +float-bar
  +tone(1)
  // the corner at the pointer's tip
  border-bottom-right-radius: 0
  user-select: none
  pointer-events: none

// the count joins the icon: room on the right, so the number has the icon's inset too
.c-drag-badge_count
  padding-right: space(3)

.c-drag-badge__count
  +text(value)
  font-variant-numeric: tabular-nums
</style>
