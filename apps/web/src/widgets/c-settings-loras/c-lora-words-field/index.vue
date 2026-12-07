<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { ref, watch } from 'vue';

import { wordsSource, wordsText, wordsToSave } from '../../../entities/lora/index.ts';
import { focusLeft, isEnter, isEscape } from '../../../shared/lib/index.ts';
import { CField } from '../../../shared/ui/index.ts';

import type { LoraEntry } from '@onart/contracts';

/**
 * `<c-lora-words-field :entry="entry" :named="false" @save="(name, words) => …" />` — the trigger words of one installed LoRA file, edited on the LoRA's page: a `c-field` cell whose label is the file's name only when `named` (a page with several files; the page head and the card say it once for a lone one) and whose value is the words joined with «, » (placeholder «Тригери»); the label line says where
 * they came from («свої», «з картки», «з файлу», «з опису», «з прикладів»). A blur or Enter saves them (`save` carries the catalog name and the words split at
 * commas; nothing is sent when the words did not change); Esc on an unsent edit takes the edit back and keeps the modal open. The × is there only for the user's
 * own words («свої»): clearing them forgets them, so the derived ones return with their source named. Words that came from the file or the card carry no ×,
 * because emptying them would bring them back. The draft follows the entry when `loras.list` answers again. Test ids: `lora-words-<catalog name>`, `lora-words-source`.
 */
const t = () => w().web.widgets.cSettingsLoras;
const props = defineProps<{ entry: LoraEntry; named: boolean }>();
const emit = defineEmits<{ save: [name: string, words: string[]] }>();

const draft = ref(wordsText(props.entry.triggerWords));
watch(
  () => wordsText(props.entry.triggerWords),
  (text) => {
    draft.value = text;
  },
);

/** Leaving the field saves; moving between its input and its × does not. */
function commit(event: FocusEvent): void {
  if (!focusLeft(event)) {
    return;
  }
  const words = wordsToSave(props.entry, draft.value);
  if (words === null) {
    draft.value = wordsText(props.entry.triggerWords);
    return;
  }
  emit('save', props.entry.name, words);
}

function onKeydown(event: KeyboardEvent): void {
  if (isEnter(event)) {
    (event.target as HTMLElement).blur();
  } else if (isEscape(event) && draft.value !== wordsText(props.entry.triggerWords)) {
    draft.value = wordsText(props.entry.triggerWords);
    event.preventDefault();
  }
}
</script>

<template>
  <c-field
    v-model="draft"
    cell
    :label="named ? entry.label : undefined"
    :placeholder="t().triggers"
    :clearable="entry.triggerSource === 'user'"
    :title="entry.name"
    :data-testid="`lora-words-${entry.name}`"
    @focusout="commit"
    @keydown="onKeydown"
  >
    <template #facts>
      <span data-testid="lora-words-source">{{ wordsSource(entry) ?? '' }}</span>
    </template>
  </c-field>
</template>
