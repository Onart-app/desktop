<script setup lang="ts">
import { computed, ref } from 'vue';

import { fractionPercent } from '../../lib/index.ts';
import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-share-ring :ours="0.14" :others="0.07" :lines="['Onart — 8,9GB', 'Інші програми — 4,7GB']" />` — a small ring of
 * shares with a tooltip of two lines: the first
 * arc is ours (the brightest icon tone), the second the others' (a quieter tone), the rest is the track. `ours` and `others` are shares of the
 * whole, 0–1; each is clamped and together they never pass the circle. A share above zero but too small to see is drawn at the
 * least visible arc, so a model that is in memory never reads as none. `lines` are the tooltip's lines (hover and keyboard
 * focus; a touch screen shows none, the ring alone stays) and the ring's accessible name. The ring is 16 px; the parent places
 * it through a class on the same node. `large` (the memory window's halves; 48 px, so «100%» fits inside) draws it with a thicker stroke (about 3.8 px
 * against 2.7) and the default slot inside it (the load percentage, centred).
 */
const props = defineProps<{
  /** Our share of the whole, 0–1. */
  ours: number;
  /** The other programs' share of the whole, 0–1. */
  others: number;
  /** The tooltip's lines, top to bottom. */
  lines: readonly string[];
  /** A 48 px ring with a thicker stroke and room for the default slot inside. */
  large?: boolean;
  /** No tooltip of its own: the owner's card is the ring's hint (the lines stay its accessible name). */
  silent?: boolean;
}>();

/** The least arc, in hundredths of the circle, a share above zero is drawn with. */
const LEAST = 3;
const root = ref<HTMLElement | null>(null);

/** The arcs in hundredths of the circle (the circle is `pathLength` 100): ours first, the others after it. */
const arcs = computed(() => {
  const sized = (share: number): number =>
    share > 0 ? Math.max(LEAST, fractionPercent(share)) : 0;
  const ours = Math.min(100, sized(props.ours));
  const others = Math.min(100 - ours, sized(props.others));
  return { ours, others };
});
const text = computed(() => props.lines.join('\n'));
/** The circle's radius and stroke in the 24-unit box: the large ring's stroke is thicker once scaled up (1.9 × 48 / 24 ≈ 3.8 px). */
const shape = computed(() => (props.large ? { r: 11, stroke: 1.9 } : { r: 9, stroke: 4 }));
</script>

<template>
  <span
    ref="root"
    class="c-share-ring"
    :class="{ 'c-share-ring_large': large }"
    role="img"
    tabindex="0"
    :aria-label="lines.join(', ')"
  >
    <c-tooltip v-if="!silent" :target="root" :text="text" />
    <svg
      class="c-share-ring__svg"
      viewBox="0 0 24 24"
      :stroke-width="shape.stroke"
      aria-hidden="true"
    >
      <circle class="c-share-ring__track" cx="12" cy="12" :r="shape.r" pathLength="100" />
      <circle
        v-if="arcs.others > 0"
        class="c-share-ring__arc c-share-ring__arc_others"
        data-testid="ring-others"
        cx="12"
        cy="12"
        :r="shape.r"
        pathLength="100"
        :stroke-dasharray="`${String(arcs.others)} 100`"
        :stroke-dashoffset="-arcs.ours"
      />
      <circle
        v-if="arcs.ours > 0"
        class="c-share-ring__arc c-share-ring__arc_ours"
        data-testid="ring-ours"
        cx="12"
        cy="12"
        :r="shape.r"
        pathLength="100"
        :stroke-dasharray="`${String(arcs.ours)} 100`"
      />
    </svg>
    <span v-if="$slots.default" class="c-share-ring__inside"><slot /></span>
  </span>
</template>

<style lang="sass" scoped>
.c-share-ring
  display: inline-flex
  flex: none
  width: size(icon-sm)
  height: size(icon-sm)
  +squircle(sm)
  &:focus-visible
    +focus-ring(true)

.c-share-ring_large
  position: relative
  width: size(share-ring-lg)
  height: size(share-ring-lg)

// what the large ring holds, centred over the circle
.c-share-ring__inside
  position: absolute
  inset: 0
  display: flex
  align-items: center
  justify-content: center

.c-share-ring__svg
  display: block
  width: 100%
  height: 100%
  // the arcs start at twelve o'clock and run clockwise
  transform: rotate(-90deg)
  fill: none

// the ring stands on a popover (the raised surface): its track is that surface's track, as a progress bar's is
.c-share-ring__track
  stroke: var(--track)

.c-share-ring__arc_ours
  stroke: icon-ink(1)

.c-share-ring__arc_others
  stroke: icon-ink(3)
</style>
