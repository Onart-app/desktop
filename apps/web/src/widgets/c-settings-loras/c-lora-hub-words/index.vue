<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { CHubSection } from '../../../shared/ui/index.ts';
import CLoraWordsField from '../c-lora-words-field/index.vue';

import type { LoraEntry } from '@onart/contracts';

/**
 * `<c-lora-hub-words :words="['pencil sketch']" :entries="entries" @save />` — «Тригери» of a LoRA's page: where the LoRA has a file on this PC,
 * one field per such file (`c-lora-words-field`: the trigger words are read and edited here, not in a row of the list; the file's name labels a field only when there are several); otherwise the words the repo's card names as plain
 * read-only chips (no hover: they do nothing), or «немає». The page places it.
 */
const t = () => w().web.widgets.cSettingsLoras;
defineProps<{
  /** The words the repo names, shown while no file of it is here. */
  words: readonly string[];
  /** The catalog entries of the files that are here. */
  entries: readonly LoraEntry[];
}>();
const emit = defineEmits<{ save: [name: string, words: string[]] }>();
</script>

<template>
  <c-hub-section :title="t().triggers">
    <div v-if="entries.length > 0" class="c-lora-hub-words__fields" data-testid="lora-words-fields">
      <c-lora-words-field
        v-for="entry in entries"
        :key="entry.name"
        :entry="entry"
        :named="entries.length > 1"
        @save="(name, list) => emit('save', name, list)"
      />
    </div>
    <ul v-else-if="words.length > 0" class="c-lora-hub-words" data-testid="lora-words">
      <li v-for="word in words" :key="word" class="c-lora-hub-words__word">{{ word }}</li>
    </ul>
    <p v-else class="c-lora-hub-words__none" data-testid="lora-words-none">
      {{ t().triggersNone }}
    </p>
  </c-hub-section>
</template>

<style lang="sass" scoped>
.c-lora-hub-words
  display: flex
  flex-wrap: wrap
  gap: space(1)
  margin: 0
  // each word stands 8 px in from its box, so the box starts that much before the label's edge and the text lines up with it
  padding: space(1) space(4) space(3) space(2)
  list-style: none

.c-lora-hub-words__word
  display: inline-flex
  align-items: center
  height: size(chip)
  padding: 0 space(2)
  +text(label, 1)

.c-lora-hub-words__none
  margin: 0
  padding: space(1) space(4) space(3)
  +text(body, 3)
</style>
