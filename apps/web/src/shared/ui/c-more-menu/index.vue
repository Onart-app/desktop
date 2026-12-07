<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CMenu from '../c-menu/index.vue';
import { useMoreButton } from './use-more-button.ts';

import type { MenuEntry, MenuMode } from '../c-menu/menu-model.ts';

/**
 * `<c-more-menu :entries :scrim testid @pick />` — «Ще» at the end of a row short of room:
 * an icon button, pressed while open, that opens an action menu with what no longer fits in the row. The parent draws it
 * only while `entries` is not empty and answers `pick`; it exposes the button (`anchor`), so the parent can hang a sheet or a popover
 * from it and give focus back to it. A row that keeps controls in the menu (choices, a slider) sets `mode="multi"` and answers
 * `v-model` and `slide`; `badge` lights the button while something in the menu is set; `byTouch` opens it for a finger (no row takes focus).
 */
withDefaults(
  defineProps<{
    entries: readonly MenuEntry[];
    /** The row floats over a picture: the button takes the scrim. */
    scrim?: boolean;
    /** The button's `data-testid`. */
    testid?: string | undefined;
    /** The menu's mode: `action` (every row acts) or `multi` (rows choose, the model holds the chosen values). */
    mode?: MenuMode;
    /** The chosen values of a `multi` menu. */
    modelValue?: string | readonly string[] | null;
    /** The least width of the menu. */
    minWidth?: number | undefined;
    /** A small dot on the button: something in the menu is set. */
    badge?: boolean;
    /** The menu opens for a finger (a phone's bar): no row takes focus, so none reads as already chosen. */
    byTouch?: boolean;
  }>(),
  {
    scrim: false,
    testid: undefined,
    mode: 'action',
    modelValue: null,
    minWidth: undefined,
    badge: false,
    byTouch: false,
  },
);
const emit = defineEmits<{
  /** An action row was picked; the menu is closing. */
  pick: [value: string];
  /** A choice of a `multi` menu changed. */
  'update:modelValue': [value: string | readonly string[] | null];
  /** A slider row of the menu moved. */
  slide: [id: string, value: number];
}>();

const { open, button, anchor } = useMoreButton();

defineExpose({ anchor });
</script>

<template>
  <span class="c-more-menu">
    <c-icon-button
      ref="button"
      icon="more"
      :label="w().web.shared.ui.more"
      :pressed="open"
      aria-haspopup="menu"
      :aria-expanded="open"
      :scrim="scrim"
      :badge="badge"
      :data-testid="testid"
      @click="open = !open"
    />
    <c-menu
      v-model:open="open"
      :mode="mode"
      :model-value="modelValue"
      align="end"
      :anchor="anchor"
      :by-touch="byTouch"
      :entries="entries"
      v-bind="minWidth === undefined ? {} : { minWidth }"
      @update:model-value="(value) => emit('update:modelValue', value)"
      @action="(value) => emit('pick', value)"
      @slide="(id, value) => emit('slide', id, value)"
    />
  </span>
</template>

<style lang="sass" scoped>
.c-more-menu
  display: flex
  flex: none
  align-items: center
</style>
