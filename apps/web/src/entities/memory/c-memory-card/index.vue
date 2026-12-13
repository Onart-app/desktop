<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CButton, CDivider, CIcon, CKbd, CShareBar } from '../../../shared/ui/index.ts';

import type { MemoryCard } from '../memory-card.ts';

/**
 * `<c-memory-card :card :all :phone @fold />` — the card a memory ring opens (the body of `c-hover-card`): the share bar with its legend (Onart, the other
 * programs, the free rest: the measured totals), a hairline, the table of who takes the memory (a swatch saying whose, the name with its `×N` or PID,
 * the size flush right; a long name wraps, never cut; with every process asked for the table scrolls at its cap and the wheel's end never moves
 * the page under it), a hairline, and the foot: how many processes there are with the Shift keycap that lists them, or on the phone a text button
 * that unfolds and folds them. The card's width is the card cap, so a change of rows never moves its edges.
 */
defineProps<{
  /** The card's view (`memoryCardOf`). */
  card: MemoryCard;
  /** Every process is listed (Shift held, or the phone's button unfolded). */
  all: boolean;
  /** A phone-sized window: no keys, the foot is a button. */
  phone: boolean;
}>();

defineEmits<{ fold: [] }>();

const words = () => w().web.entities.memory.card;
</script>

<template>
  <div class="c-memory-card" data-testid="memory-card">
    <div class="c-memory-card__block">
      <c-share-bar :parts="card.bar" />
    </div>
    <c-divider variant="zone" />
    <div
      class="c-memory-card__table"
      :class="{ 'c-memory-card__table_all': all }"
      :data-hover-scroll="all ? '' : undefined"
      data-testid="memory-card-table"
      role="table"
    >
      <div v-for="row in card.rows" :key="row.key" class="c-memory-card__row" role="row">
        <i class="c-memory-card__swatch" :class="`c-memory-card__swatch_${row.whose}`" />
        <span
          class="c-memory-card__name"
          :class="{ 'c-memory-card__name_none': row.whose === 'none' }"
          role="cell"
          >{{ row.name }}</span
        >
        <span v-if="row.meta" class="c-memory-card__meta" role="cell">{{ row.meta }}</span>
        <span class="c-memory-card__size" role="cell">{{ row.size }}</span>
      </div>
    </div>
    <c-divider variant="zone" />
    <div v-if="!phone" class="c-memory-card__foot">
      <span>{{ words().allProcesses(card.count) }}</span>
      <c-kbd :keys="shortcutKeys('memory.all-processes')" />
    </div>
    <div v-else class="c-memory-card__foot c-memory-card__foot_phone">
      <c-button small quiet data-testid="memory-card-fold" @click="$emit('fold')"
        >{{ all ? words().biggest : words().allProcesses(card.count) }}
        <c-icon
          class="c-memory-card__fold"
          :class="{ 'c-memory-card__fold_up': all }"
          name="chevron-down"
      /></c-button>
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-memory-card
  min-width: 0
  font-variant-numeric: tabular-nums

.c-memory-card__block
  padding: space(2) space(3)

// the table: one row a program (or a process), its swatch on the legend's left line, the size flush right
.c-memory-card__table
  display: flex
  flex-direction: column
  gap: space(1)
  padding: space(2) space(3)

// every process: the table scrolls at its cap, and the end of the wheel never scrolls what stands under the card
.c-memory-card__table_all
  max-height: size(filter-values-h)
  overflow-y: auto
  overscroll-behavior: contain

.c-memory-card__row
  display: flex
  flex: none
  align-items: center
  gap: space(2)
  min-width: 0
  +text(label, 1)

.c-memory-card__swatch
  display: block
  flex: none
  width: space(2)
  height: space(2)
  border-radius: radius(xs)

.c-memory-card__swatch_onart
  +share-swatch(onart)

.c-memory-card__swatch_other,
.c-memory-card__swatch_none
  +share-swatch(other)

.c-memory-card__name
  flex: 0 1 auto
  min-width: 0
  // a process name is no prose: it breaks anywhere; the meta and the size keep the first line
  overflow-wrap: anywhere

.c-memory-card__name_none
  +tone(2)

.c-memory-card__meta
  flex: none
  +text(hint, 3)

.c-memory-card__size
  flex: none
  margin-left: auto
  padding-left: space(3)
  +tone(2)

.c-memory-card__foot
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  padding: space(2) space(3)
  +text(hint, 3)

.c-memory-card__foot_phone
  padding: space(1)

.c-memory-card__fold
  +tone(2, icon)

.c-memory-card__fold_up
  transform: rotate(180deg)
</style>
