<script setup lang="ts">
import { ref } from 'vue';

import CField from '../c-field/index.vue';
import CIconButton from '../c-icon-button/index.vue';

/**
 * `<c-secret-field v-model="draft" v-model:revealed="shown" test-id="source-key-civitai" :stored="false" label="Ключ Civitai" placeholder="немає" forget-label="Забути" show-label="Показати ключ" hide-label="Сховати ключ" @forget="drop" />`
 * — the studio's one secret cell (a key or a token): a `c-field` cell with the characters masked. The studio never sends a stored secret
 * back, so the field is empty whether or not one is stored and its `placeholder` says which. Its trailing slot holds the ✕ (`forget`,
 * only while one is `stored` and nothing is typed) and the eye (`revealed`, only while something is typed: nothing else is there to
 * show). The owner commits what is typed (`focusout`, Enter, Esc go through to the field). Test ids: `<test-id>`, `-drop`, `-eye`.
 * The `facts` slot is the field's note on the label line (a refusal); `focus()` is exposed.
 */
defineProps<{
  /** The cell's label. */
  label: string;
  /** What the empty field says: a key is set, or none. */
  placeholder: string;
  /** A secret is stored: the ✕ is offered while nothing is typed. */
  stored: boolean;
  /** The ✕'s name and tooltip. */
  forgetLabel: string;
  /** The eye's name while the characters are masked. */
  showLabel: string;
  /** The eye's name while the characters are shown. */
  hideLabel: string;
  /** The field's test id; the ✕ and the eye take it with `-drop` and `-eye`. */
  testId: string;
}>();

const emit = defineEmits<{
  /** The ✕ was pressed. */
  forget: [];
}>();

/** What is typed. */
const draft = defineModel<string>({ default: '' });
/** The typed characters are shown for now. */
const revealed = defineModel<boolean>('revealed', { default: false });
const field = ref<InstanceType<typeof CField> | null>(null);

defineExpose({
  focus: (): void => {
    field.value?.focus();
  },
});
</script>

<template>
  <c-field
    ref="field"
    v-model="draft"
    cell
    secret
    :revealed="revealed"
    :clear-row="false"
    :label="label"
    :placeholder="placeholder"
    :data-testid="testId"
  >
    <template v-if="$slots.facts" #facts><slot name="facts" /></template>
    <template #trailing>
      <c-icon-button
        v-if="stored && draft === ''"
        icon="close"
        :label="forgetLabel"
        :data-testid="`${testId}-drop`"
        @click="emit('forget')"
      />
      <c-icon-button
        v-if="draft !== ''"
        icon="preview"
        :pressed="revealed"
        :label="revealed ? hideLabel : showLabel"
        :data-testid="`${testId}-eye`"
        @mousedown.prevent
        @click="revealed = !revealed"
      />
    </template>
  </c-field>
</template>
