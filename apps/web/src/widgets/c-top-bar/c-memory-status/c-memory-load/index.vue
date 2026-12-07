<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { CIcon, CShareRing, CTooltip } from '../../../../shared/ui/index.ts';
import { GB_UNIT } from '../../../../shared/lib/index.ts';
import { loadFigure, memoryFiguresOf } from '../memory-labels.ts';

import type { IconName } from '../../../../shared/ui/index.ts';

/**
 * `<c-memory-load icon="gpu" label="VRAM" :load="7" :memory :ring :stale />` — one half of the memory dropdown's top row. The left part: the processor's or the
 * card's icon (28 px) and under it the memory that goes with it, `RAM 20,3 / 64GB` (the word tertiary, the figures secondary; the label,
 * the figure and the total keep one small gap and nothing reserves width); when the reading is stale a stroked warning triangle
 * (`alert`) stands after the total, its tooltip the stale words and the time (`stale`). The right part: the ring of shares
 * (`c-share-ring` large: Onart's models, the other programs, the free rest; the tooltip says the two figures; on the phone the ring
 * alone) with the load inside, in whole percent (`23%`: the processor's in the RAM half, the card's in the VRAM half; the ring draws the memory, and the figures at the left say its volume). A load the studio
 * cannot read leaves a tertiary «—» inside the ring; with no memory either (no GPU at all) the half keeps its layout — the icon, the
 * word with «—» and the empty ring — and «немає даних» is the ring's tooltip; a memory with no reading under a load says «RAM немає». The
 * ring is 48 px so «100%» fits inside at the digits' own size; the «%» sign is a step smaller (micro) on the digits' baseline. The parent places the half (its width, its padding) and passes
 * `data-testid`.
 */
const props = defineProps<{
  /** The half's icon: the memory module or the graphics card. */
  icon: Extract<IconName, 'memory-stick' | 'gpu'>;
  /** The memory's name next to the figures: `RAM` or `VRAM`. */
  label: string;
  /** The load in percent (`cpuLoadPct`, `gpu.utilizationPct`), or null / undefined when it cannot be read. */
  load: number | null | undefined;
  /** The memory as the studio reports it (`system.status` `memory`, `gpu`), or none. */
  memory: { totalMb: number; freeMb: number } | null | undefined;
  /** The ring of shares: Onart's and the other programs' parts of the whole, 0–1, and the tooltip's two lines; absent, the ring is empty. */
  ring?: { ours: number; others: number; lines: readonly string[] } | undefined;
  /** The stale mark's tooltip («дані застаріли | 14:03»); null / absent when the reading is fresh. */
  stale?: string | null | undefined;
}>();

const figure = computed(() => loadFigure(props.load));
const figures = computed(() => (props.memory ? memoryFiguresOf(props.memory) : null));
const key = computed(() => props.label.toLowerCase());
const ringLines = computed(
  () => props.ring?.lines ?? [w().web.widgets.cTopBar.memory.noData(props.label)],
);
const mark = ref<HTMLElement | null>(null);
</script>

<template>
  <div class="c-memory-load" :class="{ 'c-memory-load_none': figure === null }">
    <div class="c-memory-load__left">
      <c-icon class="c-memory-load__icon" :name="icon" />
      <p v-if="figures" class="c-memory-load__memory" :data-testid="`memory-${key}`">
        <span class="c-memory-load__word">{{ label }}</span>
        <b class="c-memory-load__used" :data-figure="key">{{ figures.used }}</b>
        <span class="c-memory-load__total">/ {{ figures.total }}{{ GB_UNIT }}</span>
        <span
          v-if="stale"
          ref="mark"
          class="c-memory-load__stale"
          role="img"
          tabindex="0"
          :aria-label="stale"
          :data-testid="`stale-${key}`"
        >
          <c-icon name="alert" />
          <c-tooltip :target="mark" :text="stale" />
        </span>
      </p>
      <p v-else class="c-memory-load__memory" :data-testid="`memory-${key}`">
        <span class="c-memory-load__word">{{ label }}</span>
        <span class="c-memory-load__total">{{
          figure === null ? '—' : w().web.entities.workspace.look.noIcons
        }}</span>
      </p>
    </div>
    <c-share-ring
      class="c-memory-load__ring"
      large
      :data-testid="`ring-${key}`"
      :ours="ring?.ours ?? 0"
      :others="ring?.others ?? 0"
      :lines="ringLines"
    >
      <span v-if="figure !== null" class="c-memory-load__load" :data-testid="`load-${icon}`">
        <b class="c-memory-load__figure">{{ figure }}</b
        ><span class="c-memory-load__unit">%</span>
      </span>
      <span v-else class="c-memory-load__dash" :data-testid="`load-${icon}`">—</span>
    </c-share-ring>
  </div>
</template>

<style lang="sass" scoped>
// the left part (icon over the memory line) and the ring at the right edge, centred on both lines
.c-memory-load
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(2)
  min-width: 0
  font-variant-numeric: tabular-nums

.c-memory-load__left
  display: flex
  flex-direction: column
  min-width: 0

.c-memory-load__icon
  flex: none
  width: size(icon-lg)
  height: size(icon-lg)
  +tone(2, icon)

.c-memory-load_none .c-memory-load__icon
  +tone(3, icon)

.c-memory-load__ring
  flex: none
  // on the phone the half is narrow: the ring gives up 12 px so «VRAM 19,7 / 24GB» stays on one line
  +phone
    &.c-share-ring_large
      width: size(control-lg)
      height: size(control-lg)

// the load inside the ring: the figure in the label size, its sign quieter, on the figure's baseline
.c-memory-load__load
  display: inline-flex
  align-items: baseline
  white-space: nowrap

.c-memory-load__figure
  +text(label, 1)

.c-memory-load__unit
  +text(hint, 3)

.c-memory-load__dash
  +text(label, 3)

.c-memory-load__memory
  display: flex
  align-items: baseline
  column-gap: space(1)
  min-width: 0
  margin: space(1) 0 0
  // the stale triangle (20 px) stands in the line: the line is that high always, so the window does not move when it appears
  min-height: size(icon)
  white-space: nowrap
  +text(label, 2)

.c-memory-load__word
  +tone(3)

// no width is reserved: the word, the figure and the total keep the line's one small gap
.c-memory-load__used
  font-weight: inherit

// one line always: a total that does not fit a narrow half is cut, never wrapped under the figure or run under the ring
.c-memory-load__total
  flex: 0 1 auto
  min-width: 0
  +truncate

// the stale mark stands where the ring used to: after the total, on the line's centre
.c-memory-load__stale
  display: inline-flex
  align-self: center
  margin-left: space(1)
  +tone(2, icon)
  +squircle(sm)
  &:focus-visible
    +focus-ring(true)
</style>
