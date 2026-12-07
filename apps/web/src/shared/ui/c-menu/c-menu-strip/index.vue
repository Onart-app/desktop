<script setup lang="ts">
import CIconButton from '../../c-icon-button/index.vue';

import { metaParts } from '../menu-model.ts';

import type { MenuItem } from '../menu-model.ts';

/**
 * The strip at the top of a `c-menu`: the rows marked `strip` as filled icon buttons side by side, each with its label and
 * keys in a tooltip. A toggle shows by its filled icon (the entry gives that icon); a destructive one is red. Each button is a
 * row of the menu for the keyboard (`data-menu-row`): ← → move along the strip, ↑ ↓ leave it. `pick` reports the pressed row. A `disabled`
 * item is drawn refused (the dimmed tone, its `meta` as the reason under the label) and takes no press.
 */
defineProps<{
  items: readonly MenuItem[];
  /** The phone's bottom sheet: fingers, so each button is a full touch target. */
  sheet: boolean;
}>();

const emit = defineEmits<{
  pick: [item: MenuItem];
}>();
</script>

<template>
  <div class="c-menu__strip" :class="{ 'c-menu__strip_sheet': sheet }" role="group">
    <c-icon-button
      v-for="item in items"
      :key="item.value"
      class="c-menu__strip-button"
      :icon="item.icon ?? 'more'"
      :label="item.label"
      :kbd="sheet ? undefined : item.kbd"
      filled
      :danger="item.danger === true"
      :reason="item.disabled === true ? metaParts(item).join(' · ') : undefined"
      role="menuitem"
      tabindex="-1"
      data-menu-row
      :data-menu-value="item.value"
      @click="emit('pick', item)"
    />
  </div>
</template>

<style lang="sass" scoped>
// the buttons share the menu's width evenly, so the strip reads as one row of equal cells
.c-menu__strip
  flex: none
  display: flex
  gap: space(1)

.c-menu__strip-button
  flex: 1

.c-menu__strip_sheet .c-menu__strip-button
  height: size(touch-target)
</style>
