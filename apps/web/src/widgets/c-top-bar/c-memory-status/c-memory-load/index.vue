<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { computed, ref, watch } from 'vue';

import { CMemoryCard, memoryCardOf, memoryShare } from '../../../../entities/memory/index.ts';
import { GB_UNIT, PHONE_QUERY, useMediaQuery, useShiftHeld } from '../../../../shared/lib/index.ts';
import { CHoverCard, CIcon, CShareRing, CTooltip } from '../../../../shared/ui/index.ts';
import { loadFigure, memoryFiguresOf } from '../memory-labels.ts';

import type { IconName } from '../../../../shared/ui/index.ts';
import type { ModelMemory } from '@onart/contracts';

/**
 * `<c-memory-load icon="gpu" label="VRAM" :load="7" :memory :status :stale />` — one half of the memory dropdown's top row. Line 1: the processor's or the
 * card's icon (20 px) and, `space(2)` right of it, its load in whole percent (the pair's tooltip names it: «Навантаження процесора» / «Навантаження відеокарти»;
 * with no reading a tertiary «—» and the icon dim); when the reading is stale a stroked warning triangle (`alert`) stands after the load, a line's gap away,
 * its tooltip the stale words and the time (`stale`). Line 2: `RAM 20,3 / 64GB` (the word tertiary, the figures secondary; nothing reserves width).
 * The right part: the ring of shares (`c-share-ring` large: Onart's part, the other programs', the rest free) with the memory in use inside, in whole percent of
 * its total (`memoryShare`, the share the phone's bar reads). Resting on the ring (or its focus, a click, a tap) opens its card (`c-hover-card` over
 * `c-memory-card`: the bar of the measured totals and the table of who takes the memory; Shift lists every process, on the phone a button unfolds them);
 * a memory with no reading has no card and the ring's plain tooltip «VRAM — немає даних». The ring is 52 px (40 on the phone) so «100%» fits inside at the digits' own size. The
 * parent places the half (its width, its padding) and passes `data-testid`.
 */
const props = defineProps<{
  /** The half's icon: the memory module or the graphics card. */
  icon: Extract<IconName, 'memory-stick' | 'gpu'>;
  /** The memory's name next to the figures: `RAM` or `VRAM`. */
  label: string;
  /** The processor's or the card's load in percent (`cpuLoadPct`, `gpu.utilizationPct`), or null / undefined when it cannot be read. */
  load: number | null | undefined;
  /** The memory as the studio reports it (`ram`, `gpu` of the status), or none. */
  memory: { totalMb: number; freeMb: number; onartMb: number } | null | undefined;
  /** The whole status the ring's card is made of; absent while there is none. */
  status?: ModelMemory | undefined;
  /** The stale mark's tooltip («дані застаріли | 14:03»); null / absent when the reading is fresh. */
  stale?: string | null | undefined;
}>();

const figure = computed(() => loadFigure(props.load));
const figures = computed(() => (props.memory ? memoryFiguresOf(props.memory) : null));
const share = computed(() =>
  props.memory ? memoryShare(props.memory, props.memory.onartMb) : null,
);
/** The ring's arcs: Onart's and the other programs' shares of the whole, 0–1. */
const arcs = computed(() => ({
  ours: (share.value?.oursPercent ?? 0) / 100,
  others: (share.value?.othersPercent ?? 0) / 100,
}));
const key = computed(() => props.label.toLowerCase());
const loadWord = computed(() =>
  props.icon === 'gpu'
    ? w().web.widgets.cTopBar.memory.loadGpu
    : w().web.widgets.cTopBar.memory.loadCpu,
);
const ringLines = computed(() => [
  share.value === null
    ? w().web.widgets.cTopBar.memory.noData(props.label)
    : w().web.entities.memory.card.inUse(props.label, share.value.usedPercent),
]);

const phone = useMediaQuery(PHONE_QUERY);
const shift = useShiftHeld();
const cardOpen = ref(false);
/** The phone's foot unfolded every process (a phone has no Shift). */
const unfolded = ref(false);
const all = computed(() => shift.value || unfolded.value);
const card = computed(() =>
  props.status === undefined
    ? null
    : memoryCardOf(
        props.icon === 'gpu' ? 'vram' : 'ram',
        props.status,
        cardOpen.value && all.value,
      ),
);
/** The phone's foot: every process unfolds, or folds back to the biggest. */
function fold(): void {
  unfolded.value = !unfolded.value;
}
watch(cardOpen, (open) => {
  if (!open) {
    unfolded.value = false;
  }
});

const loadEl = ref<HTMLElement | null>(null);
const ringBox = ref<HTMLElement | null>(null);
const mark = ref<HTMLElement | null>(null);
</script>

<template>
  <div class="c-memory-load" :class="{ 'c-memory-load_none': figure === null }">
    <div class="c-memory-load__left">
      <span class="c-memory-load__line">
        <span
          ref="loadEl"
          class="c-memory-load__load"
          role="img"
          tabindex="0"
          :aria-label="figure === null ? loadWord : `${loadWord} ${figure} %`"
          :data-testid="`load-${icon}`"
        >
          <c-icon class="c-memory-load__icon" :name="icon" />
          <span v-if="figure !== null" class="c-memory-load__figure"
            ><b class="c-memory-load__digits">{{ figure }}</b
            ><span class="c-memory-load__unit">%</span></span
          >
          <span v-else class="c-memory-load__dash">—</span>
          <c-tooltip :target="loadEl" :text="loadWord" />
        </span>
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
      </span>
      <p class="c-memory-load__memory" :data-testid="`memory-${key}`">
        <span class="c-memory-load__word">{{ label }}</span>
        <template v-if="figures">
          <b class="c-memory-load__used" :data-figure="key">{{ figures.used }}</b>
          <span class="c-memory-load__total">/ {{ figures.total }}{{ GB_UNIT }}</span>
        </template>
        <span v-else class="c-memory-load__total">—</span>
      </p>
    </div>
    <span ref="ringBox" class="c-memory-load__ring-box">
      <c-share-ring
        class="c-memory-load__ring"
        large
        :silent="card !== null"
        :data-testid="`ring-${key}`"
        :ours="arcs.ours"
        :others="arcs.others"
        :lines="ringLines"
      >
        <span v-if="share !== null" class="c-memory-load__figure"
          ><b class="c-memory-load__digits">{{ share.usedPercent }}</b
          ><span class="c-memory-load__unit">%</span></span
        >
        <span v-else class="c-memory-load__dash">—</span>
      </c-share-ring>
    </span>
    <c-hover-card
      v-if="card !== null"
      v-model:open="cardOpen"
      :target="ringBox"
      :label="ringLines[0] ?? label"
    >
      <c-memory-card :card="card" :all="all" :phone="phone" @fold="fold" />
    </c-hover-card>
  </div>
</template>

<style lang="sass" scoped>
// the left part (line 1 the icon and its load, line 2 the memory) and the ring at the right edge, centred on both lines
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

// line 1: the icon with its load (one group, one tooltip), then the stale mark a line's gap away
.c-memory-load__line
  display: flex
  align-items: center
  gap: space(3)

.c-memory-load__load
  display: inline-flex
  align-items: center
  align-self: flex-start
  gap: space(2)
  +squircle(sm)
  &:focus-visible
    +focus-ring(true)

.c-memory-load__icon
  flex: none
  width: size(icon-lg)
  height: size(icon-lg)
  +tone(2, icon)

.c-memory-load_none .c-memory-load__icon
  +tone(3, icon)

.c-memory-load__ring-box
  display: inline-flex
  flex: none

.c-memory-load__ring
  flex: none
  // on the phone the half is narrow: the ring gives up 12 px so «VRAM 19,7 / 24GB» stays on one line
  +phone
    &.c-share-ring_large
      width: size(control-lg)
      height: size(control-lg)

// a figure in the label size, its sign quieter, on the figure's baseline
.c-memory-load__figure
  display: inline-flex
  align-items: baseline
  white-space: nowrap

.c-memory-load__digits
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

// the stale mark stands on line 1 after the load, at the icon's height: the line has room on the phone too
.c-memory-load__stale
  display: inline-flex
  align-items: center
  height: size(icon-lg)
  +tone(2, icon)
  +squircle(sm)
  &:focus-visible
    +focus-ring(true)
</style>
