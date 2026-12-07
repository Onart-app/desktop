<script setup lang="ts">
import { computed } from 'vue';

import CIcon from '../icons/c-icon/index.vue';
import CSegments from '../c-segments/index.vue';

import type { FitCard } from '../../lib/index.ts';

/**
 * `<c-fit-card :card="fitCard(tier, numbers)" />` — a model against the memory, as the fit mark's tooltip draws it (the studio's slider look): the head, the mark in its tone, the verdict
 * and what the model needs; then one bar a memory, VRAM and RAM, each a slider's track with its name inside at the left and what stays free inside at the right. On a bar the model's need
 * is a stretch in the verdict's backing tone, what is not the model's (the card's reserve, the half of the RAM it may not take) a control's grey and the free room is empty. A model that
 * does not fit adds a row under the bars: the shortfall and the note of the RAM that was counted. The figures are `fitCard`'s (what the judgement compared), so the verdict reads from the
 * picture alone. It stands on a raised surface (the tooltip's) and takes the width its parent gives it.
 */
const props = defineProps<{ card: FitCard }>();

const TONES = { full: 'ok', partial: 'warn', none: 'bad' } as const;
const NAMES = { vram: 'VRAM', ram: 'RAM' } as const;

const tone = computed(() => TONES[props.card.tier]);

/** A bar's stretches left to right: what is not the model's, what it needs, what stays free. */
const partsOf = (bar: FitCard['bars'][number]) => [
  { kind: 'others', share: bar.others },
  { kind: 'need', share: bar.need },
  { kind: 'free', share: bar.free },
];
</script>

<template>
  <span class="c-fit-card" :class="`c-fit-card_${tone}`" :data-tier="card.tier">
    <span class="c-fit-card__head">
      <c-icon class="c-fit-card__mark" name="fit" />
      <span class="c-fit-card__verdict">{{ card.verdict }}</span>
      <span class="c-fit-card__need">
        <span class="c-fit-card__label">{{ card.needLabel }}</span>
        <span class="c-fit-card__figure">{{ card.need }}</span>
      </span>
    </span>
    <span class="c-fit-card__bars">
      <span
        v-for="bar in card.bars"
        :key="bar.kind"
        class="c-fit-card__bar"
        role="img"
        :aria-label="`${NAMES[bar.kind]}: ${bar.freeWord}`"
        :data-bar="bar.kind"
      >
        <c-segments class="c-fit-card__stretches" :parts="partsOf(bar)" />
        <span class="c-fit-card__name">{{ NAMES[bar.kind] }}</span>
        <span class="c-fit-card__value">{{ bar.freeWord }}</span>
      </span>
    </span>
    <span v-if="card.short !== undefined" class="c-fit-card__short" data-testid="fit-card-short">
      <c-icon class="c-fit-card__alert" name="alert" />
      <span class="c-fit-card__lack">{{ card.short.word }}</span>
      <span class="c-fit-card__note">{{ card.short.note }}</span>
    </span>
  </span>
</template>

<style lang="sass" scoped>
// the card's width is its parent's (the tooltip's cap, or the screen's width less its gutters)
.c-fit-card
  display: flex
  flex-direction: column
  min-width: 0

.c-fit-card__head
  display: flex
  align-items: center
  gap: space(3)
  padding: space(3) space(3) space(2)

// the mark in the verdict's tone
.c-fit-card__mark
  flex: none
  width: size(icon-mark)
  height: size(icon-mark)

.c-fit-card_ok .c-fit-card__mark
  color: signal(success)

.c-fit-card_warn .c-fit-card__mark
  color: signal(warning)

.c-fit-card_bad .c-fit-card__mark
  color: signal(danger)

.c-fit-card__verdict
  flex: 1
  min-width: 0
  +text(title)

.c-fit-card__need
  display: flex
  flex-direction: column
  align-items: flex-end
  text-align: right

.c-fit-card__label
  +text(hint)

.c-fit-card__figure
  white-space: nowrap
  +text(value)

.c-fit-card__bars
  display: flex
  flex-direction: column
  gap: space(1)
  padding: 0 space(3) space(3)

// a slider's track: the name inside at the left, the value at the right
.c-fit-card__bar
  position: relative
  display: block
  height: size(slider)
  overflow: hidden
  +squircle(sm)
  +track

// the stretches fill the track by a well's padding all round, a well's gap between them
.c-fit-card__stretches
  position: absolute
  inset: 0
  padding: space(.5)

.c-fit-card__stretches :deep([data-kind])
  border-radius: radius(xs)

.c-fit-card__stretches :deep([data-kind='others'])
  background: var(--control)

.c-fit-card_ok :deep([data-kind='need'])
  background: signal(success, backing)

.c-fit-card_warn :deep([data-kind='need'])
  background: signal(warning, backing)

.c-fit-card_bad :deep([data-kind='need'])
  background: signal(danger, backing)

.c-fit-card__name,
.c-fit-card__value
  position: absolute
  top: 0
  bottom: 0
  display: flex
  align-items: center
  white-space: nowrap

.c-fit-card__name
  left: space(3)
  +text(body)

.c-fit-card__value
  right: space(3)
  font-variant-numeric: tabular-nums
  +text(value)

.c-fit-card__short
  display: flex
  align-items: center
  gap: space(2)
  padding: space(.5) space(3) space(3)
  +text(body)

.c-fit-card__alert
  width: size(icon-sm)
  height: size(icon-sm)
  +alert-icon

.c-fit-card__note
  margin-left: auto
  +text(hint)
</style>
