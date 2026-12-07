<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import CIcon from '../icons/c-icon/index.vue';

/**
 * `<c-hub-wide test-prefix="llm" text="abliterated" @press />` — the last row of a catalog's Hugging Face list when the typed text is three characters or more:
 * «Шукати “abliterated” на всьому Hugging Face» (`search` icon), a text row flush between hairlines like a list row. A press asks the studio
 * once (`press`). The section decides when it is offered (`c-catalog-pane` `after` slot, `useWideSearch`). Test id: `<test-prefix>-wide`.
 */
defineProps<{ testPrefix: string; text: string }>();
const emit = defineEmits<{ press: [] }>();
</script>

<template>
  <button
    class="c-hub-wide"
    type="button"
    :data-testid="`${testPrefix}-wide`"
    @click="emit('press')"
  >
    <c-icon name="search" />
    <span class="c-hub-wide__text">{{ w().web.shared.ui.hub.searchAll(text) }}</span>
  </button>
</template>

<style lang="sass" scoped>
.c-hub-wide
  display: flex
  align-items: center
  gap: space(2)
  width: 100%
  min-height: size(control-lg)
  padding: space(2) space(4)
  text-align: left
  +hairline(top)
  +hover-layer
  +text(body, 2)

.c-hub-wide__text
  min-width: 0
  +truncate
</style>
