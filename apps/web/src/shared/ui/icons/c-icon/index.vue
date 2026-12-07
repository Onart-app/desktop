<script setup lang="ts">
import { computed, useId } from 'vue';

import { iconMaskPaths } from '../icon-paths.ts';
import { materialMaskPaths } from '../material-glyphs.ts';
import { STEM } from '../own-icons.ts';
import { iconEntry, isMaterialIcon } from '../registry.ts';

import type { IconName, RatioIconName } from '../registry.ts';

/**
 * `<c-icon name="thumb-up" />` — one registry icon at the studio's standard: 20 px on a 20-unit
 * grid (a unit is a pixel), a Material Symbol's outline or an own drawing whose lines are `STEM` wide with round caps and joins,
 * `currentColor`. The size is not a prop: one standard. Decorative (`aria-hidden`); the control that holds it carries the label.
 *
 * Painted ONCE: the glyph is drawn in an opaque colour inside an alpha `<mask>` and one
 * `<rect>` of `currentColor` shows through it, so the tone's alpha (white 68%) never stacks where two
 * strokes, or a fill and a stroke, meet. The glyph's elements go in as one `<path>` per paint (`maskPaths`), so their
 * anti-aliased edge pixels, which show at the real size, are covered once too.
 */
const props = defineProps<{
  /**
   * The semantic name in the registry, a proportion icon of any ratio (`ratio-21-9`), or a Material Symbols icon by its name (`material:flight`, a
   * workspace's pick): that one is drawn from the glyph the studio serves, fetched once; until it arrives the icon is an empty square of its size.
   */
  name: IconName | RatioIconName;
}>();

const maskId = `c-icon-${useId()}`;
const paths = computed(() =>
  isMaterialIcon(props.name) ? materialMaskPaths(props.name) : iconMaskPaths(iconEntry(props.name)),
);
</script>

<template>
  <svg class="c-icon" viewBox="0 0 20 20" aria-hidden="true">
    <mask
      :id="maskId"
      class="c-icon__mask"
      mask-type="alpha"
      maskUnits="userSpaceOnUse"
      x="0"
      y="0"
      width="20"
      height="20"
    >
      <g class="c-icon__glyph" :stroke-width="STEM">
        <path v-for="(shape, i) in paths" :key="i" :d="shape.d" v-bind="shape.attributes" />
      </g>
    </mask>
    <rect class="c-icon__paint" width="20" height="20" :mask="`url(#${maskId})`" />
  </svg>
</template>

<style lang="sass" scoped>
.c-icon
  display: block
  flex: none
  width: size(icon)
  height: size(icon)

// the glyph is only a stencil: opaque ink, since with `mask-type: alpha` only alpha counts
.c-icon__glyph
  color: text-ink(1)
  fill: none
  stroke: currentcolor
  stroke-linecap: round
  stroke-linejoin: round

// the one paint: the parent's tone, once
.c-icon__paint
  fill: currentcolor
  stroke: none
</style>
