<script setup lang="ts">
import { computed } from 'vue';

import CDivider from '../../c-divider/index.vue';
import CFitMark from '../../c-fit-mark/index.vue';
import { metaColumnProperty } from '../menu-model.ts';

import type { FitCard } from '../../../lib/index.ts';
import type { FitTone } from '../../c-fit-mark/fit-tone.ts';

/**
 * The right-hand meta of a `c-menu` row: its parts in tabular figures, a thin vertical hairline between them
 * (`['12GB', 'fp8']`), and, when the row has one, the memory-fit mark as the LAST cell: the marks of a menu stand in one
 * column at the row's right edge, whatever the parts before them say, instead of floating after each label. A mark is a 4 px bar (the slot
 * stays empty for `unknown`), so a menu where some rows have a reading and some have not keeps one x for the parts too. A part is a box
 * (`data-meta-col`, counted from the row's right end: the last part is column 1) that centres its text both ways; the menu measures the widest
 * box of each column and sets `--menu-meta-<column>` on its panel, and a box reads its own column's through `--meta-col` (set from its index),
 * so the parts and the hairlines between them stand at one x down the list.
 * The root span takes the row's classes for its tone, so a lit row lifts it.
 */
const props = defineProps<{
  parts: readonly string[];
  /** The fit tone of the row's mark; absent draws none. */
  fit?: FitTone | undefined;
  /** What the mark says on hover. */
  fitHint?: string | undefined;
  /** The figures of the card the mark's hover shows; absent: the words of `fitHint`. */
  fitCard?: FitCard | undefined;
}>();

/** The parts with the column each stands in, counted from the row's right end (the last part is column 1). */
const columns = computed(() =>
  props.parts.map((part, at) => ({
    part,
    at,
    column: props.parts.length - at,
    property: metaColumnProperty(props.parts.length - at),
  })),
);
</script>

<template>
  <span class="c-menu__meta">
    <template v-for="{ part, at, column, property } in columns" :key="at">
      <c-divider v-if="at > 0" class="c-menu__meta-sep" variant="vertical" />
      <!-- the spaces around the text keep the row's text reading in words (a screen reader, `textContent`); at a box's edge they draw nothing -->
      <span
        class="c-menu__meta-part"
        :data-meta-col="column"
        :style="{ '--meta-col': `var(${property})` }"
        >{{ ` ${part} ` }}</span
      >
    </template>
    <c-divider
      v-if="fit !== undefined && parts.length > 0"
      class="c-menu__meta-sep"
      variant="vertical"
    />
    <c-fit-mark v-if="fit !== undefined" :tone="fit" :hint="fitHint" :card="fitCard" />
  </span>
</template>

<style lang="sass" scoped>
// a gap of its own before the label, as the keycaps have (`c-menu__kbd`): the row's gap alone left the count at a long name's last letter
.c-menu__meta
  display: inline-flex
  align-items: center
  margin-left: auto
  padding-left: space(3)
  font-variant-numeric: tabular-nums
  white-space: nowrap
  +text(label, 2)

// a part is a box centred both ways, as wide as its column's widest (the menu sets the custom property, absent: the text's own width)
.c-menu__meta-part
  display: inline-flex
  align-items: center
  justify-content: center
  text-align: center
  min-width: var(--meta-col)

.c-menu__meta-sep
  flex: none
  margin: 0 space(2)
</style>
