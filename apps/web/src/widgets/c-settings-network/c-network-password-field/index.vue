<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';

import { PASSWORD_WORDS } from '../../../entities/settings/index.ts';
import { portFieldListeners } from '../../../shared/lib/index.ts';
import { CField, CIconButton } from '../../../shared/ui/index.ts';
import CNetworkNote from '../c-network-note/index.vue';
import { passwordFormWords } from '../network-view.ts';
import type { usePassword } from '../use-password.ts';

/**
 * `<c-network-password-field :password="password" />` — the password field of the «Мережа» section, always in sight, whether the
 * «Увімкнути авторизацію» switch is on or off. It is labelled «Пароль» in every state; with none stored its placeholder is «Введіть пароль». It is masked with an eye (`revealed`); a stored password shows as dots, which typing replaces. It
 * commits when focus leaves it or on Enter and Esc takes the edit back; there is no button (`use-password.ts` owns the rules and the
 * state). A refusal («Мінімум 4 символи») or the ask «Спершу задайте пароль» stands on the field's label line. The parent places it.
 */
const props = defineProps<{ password: ReturnType<typeof usePassword> }>();
const password = props.password;
const field = ref<InstanceType<typeof CField> | null>(null);

// the switch pressed on with no password (or the access switch asking for one) puts the caret in the field
async function focusField(): Promise<void> {
  await nextTick();
  field.value?.focus();
}
watch(password.focusTick, focusField);
// an ask made before the section was drawn (the top bar's access switch) is kept by the count
onMounted(() => {
  if (password.focusTick.value > 0) {
    void focusField();
  }
});

const { onKeydown, onFocusOut } = portFieldListeners(() => password.commit());
</script>

<template>
  <div @keydown.esc="password.onEscape">
    <c-field
      ref="field"
      v-model="password.draft.value"
      cell
      secret
      :revealed="password.shown.value"
      :clear-row="false"
      :label="PASSWORD_WORDS.field"
      :placeholder="password.isSet.value ? passwordFormWords().stored : passwordFormWords().empty"
      data-testid="network-password-field"
      @input="password.edit"
      @focusout="onFocusOut"
      @keydown="onKeydown"
    >
      <template #facts>
        <c-network-note :note="password.note.value" data-testid="network-password-note" />
      </template>
      <template #trailing>
        <c-icon-button
          icon="preview"
          :pressed="password.shown.value"
          :label="password.shown.value ? passwordFormWords().hide : passwordFormWords().show"
          data-testid="network-password-eye"
          @mousedown.prevent
          @click="password.shown.value = !password.shown.value"
        />
      </template>
    </c-field>
  </div>
</template>
