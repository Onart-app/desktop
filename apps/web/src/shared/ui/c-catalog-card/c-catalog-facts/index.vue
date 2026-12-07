<script setup lang="ts">
import { computed } from 'vue';

import CHubWord from '../../c-hub-word/index.vue';
import CIcon from '../../icons/c-icon/index.vue';

import type { CatalogFact } from '../catalog-card-types.ts';

/**
 * `<c-catalog-facts :facts test-prefix="llm" />` — the facts line of a catalog's card and of a model's page: a row of tags, every one an icon and its word (never a word alone, never an icon alone), each as wide as its
 * word, 12 px between them, from the row's start, in the order of its `slot`; a missing fact takes no room. The row wraps to the next line instead of running out of the room, and a word that is longer than
 * the room is cut inside its fact, so a fact never runs into what stands after the line. 20 px tall, whatever the facts. The default slot adds items of the card's after the last fact, in the same row (the page's stats on the phone). Test ids:
 * `<test-prefix>-facts` (the line), `-fact-<slot>`. The card places it.
 */
const props = defineProps<{
  testPrefix: string;
  facts: readonly CatalogFact[];
}>();
defineSlots<{ default?: () => unknown }>();

/** The facts in the order of their slots. */
const ordered = computed(() => props.facts.toSorted((a, b) => a.slot - b.slot));
</script>

<template>
  <div class="c-catalog-facts" :data-testid="`${testPrefix}-facts`">
    <span
      v-for="fact in ordered"
      :key="fact.slot"
      class="c-catalog-facts__fact"
      :data-slot="fact.slot"
      :data-testid="`${testPrefix}-fact-${String(fact.slot)}`"
    >
      <c-icon class="c-catalog-facts__icon" :name="fact.icon" />
      <c-hub-word class="c-catalog-facts__text" :word="fact.text" :hint="fact.hint" />
    </span>
    <slot />
  </div>
</template>

<style lang="sass" scoped>
// every fact takes the room its words need and the row wraps, from the start edge, by one gap
.c-catalog-facts
  display: flex
  flex-wrap: wrap
  align-items: center
  justify-content: flex-start
  column-gap: space(3)
  row-gap: space(0.5)
  min-width: 0
  min-height: size(icon)

.c-catalog-facts__fact
  display: inline-flex
  flex: none
  align-items: center
  gap: space(1)
  min-width: 0
  max-width: 100%
  +text(label, 2)

.c-catalog-facts__icon
  flex: none
  width: size(icon-sm)
  height: size(icon-sm)
  +tone(2, icon)

.c-catalog-facts__text
  min-width: 0
  +truncate
</style>
