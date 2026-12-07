<script setup lang="ts">
import { PageStack } from '../page-stack.ts';

/**
 * `<c-page-group title="Стандарт"><c-page-row …/></c-page-group>` — a head and its rows on a `c-page` (the page draws the hairline above it): the title in the
 * label role on the page's insets, 12 px above it, the rows right under it with a hairline between them as on the page. Replaces the hand-made label of a section.
 * The optional `actions` slot stands at the label's end on the same line: the group's one primary button («Підключитися»).
 */
defineProps<{ title: string }>();
defineSlots<{ default?: () => unknown; actions?: () => unknown }>();
defineOptions({ pageItem: true });
</script>

<template>
  <div class="c-page-group">
    <div class="c-page-group__head">
      <h4 class="c-page-group__label">{{ title }}</h4>
      <div v-if="$slots.actions" class="c-page-group__actions"><slot name="actions" /></div>
    </div>
    <page-stack><slot /></page-stack>
  </div>
</template>

<style lang="sass" scoped>
.c-page-group__head
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  +page-padding
  padding-bottom: 0

.c-page-group__label
  min-width: 0
  +text(label)
  +truncate

.c-page-group__actions
  flex: none
</style>
