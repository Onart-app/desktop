<script setup lang="ts">
import { ref } from 'vue';

import CIconButton from '../c-icon-button/index.vue';
import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-filter-tag text="Розробник: Qwen" hint="…" remove-label="Прибрати «Розробник»" @remove />` — a chosen filter under the catalog's
 * search: a 28 px chip, the field and its values as one text, and the one × that clears the field. A tag that
 * counts its values («Квант: 3») tells the whole list in a tooltip (`hint`). The × is the only control; the head places the tag.
 */
defineProps<{
  /** «Розробник: Qwen», «Квант: Q4_K_M, Q5_K_M», «Квант: 3». */
  text: string;
  /** The whole list when `text` counts the values. */
  hint?: string | undefined;
  /** The × 's accessible name and tooltip. */
  removeLabel: string;
}>();
const emit = defineEmits<{ remove: [] }>();

const tag = ref<HTMLElement | null>(null);
</script>

<template>
  <span ref="tag" class="c-filter-tag">
    <span class="c-filter-tag__text">{{ text }}</span>
    <c-icon-button
      class="c-filter-tag__remove"
      icon="close"
      size="compact"
      :label="removeLabel"
      @click="emit('remove')"
    />
    <c-tooltip :target="tag" :text="hint ?? ''" />
  </span>
</template>

<style lang="sass" scoped>
// a quiet filled chip: the one place a catalog's filters show as objects
.c-filter-tag
  display: inline-flex
  align-items: center
  gap: space(.5)
  height: size(chip)
  padding: 0 space(.5)
  +filter-tag(text-start)
  +filter-tag
  +text(label, 1)
  white-space: nowrap
  max-width: 100%

.c-filter-tag__text
  min-width: 0
  +truncate
</style>
