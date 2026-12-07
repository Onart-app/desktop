<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { useKeyWrite } from '../../../entities/settings/index.ts';
import { focusLeft, isEnter, isEscape, KEY_WORDS, oneAtATime } from '../../../shared/lib/index.ts';
import { CSecretField, showToast } from '../../../shared/ui/index.ts';

import type { SourceKeyName } from '@onart/contracts';

/**
 * `<c-source-key-cell name="civitai" :stored="false" :focus="0" />` — one secret cell of the keys page (the way with a secret): «Токен Hugging Face» or «Ключ Civitai». The field
 * is empty whether or not a key is stored (the studio never sends it back): its placeholder says «задано» or «немає», what is typed is masked and the eye (there while something is typed: nothing else is there to show) shows it for now, a typed key is
 * sent on `focusout` or Enter (one `settings.set` with only this key), Esc takes the typed text back, and the ✕ «Забути» (only while one is stored and nothing is being typed) sends an empty one, silently.
 * `focus` is a counter: each rise puts the caret in the field (a «Додати ключ» asked for this cell). Test ids: `source-key-<name>`, `-eye`, `-drop`.
 */
const props = defineProps<{
  name: SourceKeyName;
  /** A key is stored (`settings.get`). */
  stored: boolean;
  /** Rises when the cell is asked for. */
  focus: number;
}>();

const words = KEY_WORDS[props.name];
const t = () => w().web.widgets.cSettingsSources;
const write = useKeyWrite();
const draft = ref('');
const shown = ref(false);
const field = ref<InstanceType<typeof CSecretField> | null>(null);

async function focusField(): Promise<void> {
  await nextTick();
  field.value?.focus();
}
watch(
  () => props.focus,
  () => void focusField(),
);
onMounted(() => {
  if (props.focus > 0) {
    void focusField();
  }
});

const commit = oneAtATime(async (): Promise<void> => {
  const text = draft.value.trim();
  if (text === '') {
    return;
  }
  const outcome = await write(props.name, text);
  if (outcome === 'stored') {
    draft.value = '';
    shown.value = false;
  } else {
    showToast({ text: outcome === 'refused' ? words.refused : t().notSaved, failed: true });
  }
});

/** The ✕ forgets the key at once; success is silent (the placeholder says «немає»), and no undo is offered: the window never held the key to put back. */
async function drop(): Promise<void> {
  if ((await write(props.name, '')) !== 'stored') {
    showToast({ text: t().notSaved, failed: true });
  }
}

function onFocusOut(event: FocusEvent): void {
  if (focusLeft(event)) {
    void commit();
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (isEnter(event)) {
    (event.target as HTMLElement).blur();
  } else if (isEscape(event) && draft.value !== '') {
    draft.value = '';
    shown.value = false;
    event.preventDefault();
  }
}
</script>

<template>
  <c-secret-field
    ref="field"
    v-model="draft"
    v-model:revealed="shown"
    :label="words.cell"
    :placeholder="stored ? t().keySet : t().keyNone"
    :stored="stored"
    :forget-label="t().forget"
    :show-label="t().showKey"
    :hide-label="t().hideKey"
    :test-id="`source-key-${name}`"
    @forget="() => void drop()"
    @focusout="onFocusOut"
    @keydown="onKeydown"
  />
</template>
