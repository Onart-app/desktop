<script setup lang="ts">
import { useRemoteRights } from '../../../entities/settings/index.ts';
import { CPageRow, CSettingRow } from '../../../shared/ui/index.ts';
import CCapCell from './c-cap-cell/index.vue';

import type { useCaps } from './use-caps.ts';

/**
 * `<c-caps-pair :caps="caps" />` — the studio's two memory ceilings of «Локальний рушій»: «Виділена RAM» and «Виділена VRAM»,
 * two `c-cap-cell` sliders, each from the least the
 * studio runs on to the PC's whole amount, which is where it stands by default. The studio counts each as its whole memory, even
 * when the PC has more free. Another device reads them as facts. It is a row of the page it stands in (a page item: the page draws the hairline above
 * it), so its parent draws it only when `caps.cells` is not empty: a memory the PC gives no reading of has no ceiling. The default slot holds the idle times' two blocks (`c-idle-pair`): the row is a grid of two columns,
 * the ceilings in the left one («Виділена RAM» over «Виділена VRAM») and the idle times in the right («У RAM після простою» over «Вивантажити після простою»); stacked below the modal's body width, in the order of the ceilings, then the idle times.
 */
defineSlots<{ default?: () => unknown }>();
defineProps<{
  /** The ceilings' state (`useCaps()`), read by the memory section, which draws the pair only for a non-empty `cells`. */
  caps: ReturnType<typeof useCaps>;
}>();
defineOptions({ pageItem: true });
// the ceilings are the engine's start flags: this PC's whatever the rights say, as the engine flags are
const readOnly = !useRemoteRights().onPc;
</script>

<template>
  <c-page-row v-if="!readOnly" :cells="2" class="c-caps-pair" data-testid="memory-caps">
    <c-page-row
      v-for="(cell, at) in caps.cells.value"
      :key="cell.kind"
      class="c-caps-pair__cap"
      :class="{ 'c-caps-pair__low c-caps-pair__cap_low': at > 0 }"
    >
      <c-cap-cell
        :label="cell.label"
        :gb="cell.gb"
        :min-gb="cell.minGb"
        :max-gb="cell.maxGb"
        :data-testid="`memory-cap-${cell.kind}`"
        @pick="(gb) => void caps.pick(cell.kind, gb)"
      />
    </c-page-row>
    <slot />
  </c-page-row>
  <c-page-row v-else :cells="1">
    <c-setting-row
      v-for="cell in caps.cells.value"
      :key="cell.kind"
      :title="cell.label"
      :value="cell.word"
      :data-testid="`memory-cap-${cell.kind}`"
    />
  </c-page-row>
</template>

<style lang="sass">
// not scoped: the idle cells are slot content of another scope. Two columns: the ceilings in the first, the idle times in the second, each
// pair one over the other; the lower cells take a hairline above (the left one has none beside it, the row's own hairline is the second column's)
.c-caps-pair
  grid-auto-flow: dense

.c-caps-pair .c-caps-pair__cap
  grid-column: 1

.c-caps-pair .c-caps-pair__idle
  grid-column: 2

.c-caps-pair .c-caps-pair__low
  position: relative

  &::before
    content: ''
    position: absolute
    top: 0
    right: 0
    left: 0
    +divider-horizontal

.c-caps-pair .c-caps-pair__cap_low
  box-shadow: none

+container-below(panel, panel-model)
  .c-caps-pair .c-caps-pair__cap,
  .c-caps-pair .c-caps-pair__idle
    grid-column: auto
</style>
