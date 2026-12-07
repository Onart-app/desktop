<script setup lang="ts">
import CMenu from '../c-menu/index.vue';

import type { useRowMenu } from '../../lib/index.ts';
import type { MenuEntry, MenuPick } from '../c-menu/menu-model.ts';

/**
 * `<c-row-menu :menu="rowMenu" :entries @action />` — the context menu of a list's rows: an action `c-menu` that hangs where the row's
 * `menu` event asked (`useRowMenu`'s open state, point and touch flag) and opens, closes and tells what was picked as `c-menu` does.
 */
const props = defineProps<{
  /** The list's `useRowMenu()` state, the same object the list's rows ask through. */
  menu: ReturnType<typeof useRowMenu>;
  entries: readonly MenuEntry[];
}>();
const emit = defineEmits<{
  action: [value: string, pick: MenuPick];
}>();
// the state's refs are fixed for the list's life: read once, so the v-model writes the ref itself
const { open, point, byTouch } = props.menu;
</script>

<template>
  <c-menu
    v-model:open="open"
    mode="action"
    :anchor="point"
    :by-touch="byTouch"
    :entries="entries"
    @action="(value, pick) => emit('action', value, pick)"
  />
</template>
