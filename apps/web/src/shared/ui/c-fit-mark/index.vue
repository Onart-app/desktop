<script setup lang="ts">
import { computed } from 'vue';

import CFitCard from '../c-fit-card/index.vue';
import CHubMark from '../c-hub-files/c-hub-mark/index.vue';

import type { FitCard } from '../../lib/index.ts';
import type { MarkTone } from '../c-catalog-card/catalog-card-types.ts';
import type { FitTone } from './fit-tone.ts';

/**
 * `<c-fit-mark tone="full" hint="Влазить у VRAM" :card="fitCard(tier, numbers)" />` — how a model runs on this PC as one coloured icon (`fit`, the speedometer) with its tooltip: `full` (fits the GPU's memory) green, `partial` (the GPU and the RAM together)
 * orange, `none` (neither) red. `unknown` draws nothing and takes no room: a row without a reading starts where its text does. The meaning lives in `hint` and in the icon's accessible name, never in the colour alone.
 * With `card` (the figures of `fitCard`) the hover is the card of two bars, VRAM and RAM, the model's need drawn on them; without it (the need or the card is not known) the hover is the words of `hint`.
 * `size="mark"` is the 18 px icon of a card's and a page's head, otherwise the 16 px of a row.
 * The parent places it, before the word or the name it belongs to; the card's and the page's own mark is the same icon (`fitMark`).
 */
const props = defineProps<{
  tone: FitTone;
  /** What the mark says to a screen reader and, without a card, on hover: «Влазить у VRAM». Absent: a decorative icon. */
  hint?: string | undefined;
  /** The figures of the card the hover shows (`fitCard`); absent: the words alone. */
  card?: FitCard | undefined;
  /** The icon's side: the row's `sm` (default) or the head's `mark`. */
  size?: 'sm' | 'mark' | undefined;
}>();

const TONES: Readonly<Record<Exclude<FitTone, 'unknown'>, MarkTone>> = {
  full: 'ok',
  partial: 'warn',
  none: 'bad',
};

const markTone = computed(() => (props.tone === 'unknown' ? undefined : TONES[props.tone]));
</script>

<template>
  <c-hub-mark
    v-if="markTone !== undefined"
    class="c-fit-mark"
    :class="{ 'c-fit-mark_mark': size === 'mark' }"
    icon="fit"
    :label="hint ?? ''"
    :tone="markTone"
    :data-tone="tone"
  >
    <template v-if="card !== undefined" #default>
      <c-fit-card class="c-fit-mark__card" :card="card" />
    </template>
  </c-hub-mark>
</template>

<style lang="sass" scoped>
.c-fit-mark
  display: inline-flex
  flex: none
  width: size(icon-sm)
  height: size(icon-sm)
  :deep(.c-icon)
    width: size(icon-sm)
    height: size(icon-sm)

.c-fit-mark.c-fit-mark_mark
  width: size(icon-mark)
  height: size(icon-mark)
  :deep(.c-icon)
    width: size(icon-mark)
    height: size(icon-mark)

// the card's width: the tooltip's cap, on a narrow screen the screen's width less its gutters
$card-w: min(#{size(tooltip-card-w)}, calc(100vw - #{space(8)}))

.c-fit-mark__card
  width: $card-w
</style>
