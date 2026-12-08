<script setup lang="ts">
import CIcon from '../icons/c-icon/index.vue';

import type { WorkspaceColor } from '@onart/contracts';
import type { IconName } from '../icons/registry.ts';

/**
 * `<c-color-tile color="teal" icon="profile-detail" />` — a workspace's mark: a rounded square (the radius of the small
 * controls) filled with the workspace's colour, its glyph black on it. Without `icon` it is a swatch. Every place that shows a workspace
 * draws this one — the panel's head and rail, the menu rows, the phone's drawer, the settings popover, its swatches and its icon
 * grid, one 24 px tile (the 20 px glyph inset 2 px). Decorative (`aria-hidden`): the control that holds it
 * carries the name.
 */
withDefaults(
  defineProps<{
    /** The workspace's colour (grey is the default one). */
    color: WorkspaceColor;
    /** The glyph on the tile; absent: a swatch. */
    icon?: IconName | undefined;
  }>(),
  { icon: undefined },
);
</script>

<template>
  <span
    class="c-color-tile"
    :class="`c-color-tile_hue_${color}`"
    aria-hidden="true"
    data-icon-free="a workspace's mark: its glyph in black on its colour"
  >
    <c-icon v-if="icon" :name="icon" />
  </span>
</template>

<style lang="sass" scoped>
// the glyph is black (`ws-glyph`) on the colour, whatever the tone of the control around it
.c-color-tile
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  +squircle(sm)
  width: size(icon-lg)
  height: size(icon-lg)
  color: workspace-tone(ws-glyph)

+workspace-hues('c-color-tile_hue_', background-color)
</style>
