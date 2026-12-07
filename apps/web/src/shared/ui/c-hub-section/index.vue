<script setup lang="ts">
import CDivider from '../c-divider/index.vue';

/**
 * `<c-hub-section title="Кванти"><c-hub-files … /></c-hub-section>` — a labelled group on a hub card: a hairline, the
 * heading 13/600 and what the card puts under it (file rows, trigger words, the README excerpt). The card places it and decides the content.
 * `divider: false` leaves the hairline above to the parent (a column). The `meta` slot stands at the head's end (a group's total size, a word); a head without it is the plain label. `count` is a figure beside the title (how many there are in all: a repo's quants), tertiary, tabular. Test ids: `hub-section-head`, `hub-section-count`.
 */
withDefaults(defineProps<{ title: string; divider?: boolean; count?: number | undefined }>(), {
  divider: true,
  count: undefined,
});
defineSlots<{ default?: () => unknown; meta?: () => unknown }>();
</script>

<template>
  <c-divider v-if="divider" />
  <div class="c-hub-section__head" data-testid="hub-section-head">
    <h4 class="c-hub-section__label">
      {{ title
      }}<span
        v-if="count !== undefined"
        class="c-hub-section__count"
        data-testid="hub-section-count"
        >{{ count }}</span
      >
    </h4>
    <span v-if="$slots.meta" class="c-hub-section__meta"><slot name="meta" /></span>
  </div>
  <slot />
</template>

<style lang="sass" scoped>
.c-hub-section__head
  display: flex
  align-items: baseline
  justify-content: space-between
  gap: space(3)
  padding: space(3) space(4) 0

.c-hub-section__label
  margin: 0
  +text(label)

// the count after the title: a figure in the tertiary tone, one space of 4 px from the word
.c-hub-section__count
  margin-inline-start: space(1)
  font-variant-numeric: tabular-nums
  +tone(3)

.c-hub-section__meta
  display: inline-flex
  gap: space(2)
  font-variant-numeric: tabular-nums
  white-space: nowrap
  +text(label, 3)
</style>
