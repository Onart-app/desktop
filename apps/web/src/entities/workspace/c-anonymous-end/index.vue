<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CConfirm } from '../../../shared/ui/index.ts';
import { endQuestion } from '../anonymous.ts';
import { useAnonymousQuestion, useAnonymousSession } from '../use-anonymous.ts';

const t = () => w().web.entities.workspace.anonymous;

/**
 * `<c-anonymous-end />` — the one question that ends the anonymous session: «Завершити сеанс? Усі N зображень
 * буде видалено назавжди» with [Завершити] and [Скасувати], asked once whichever control began the end (the session head's end button, the menu row's,
 * `useAnonymousSession().requestEnd`). [Завершити] ends the session with `discard`; anything else leaves it as it was. The page
 * draws it once.
 */
const question = useAnonymousQuestion();
const { confirmEnd } = useAnonymousSession();

const open = computed({
  get: () => question.unsaved !== null,
  set: (value) => {
    if (!value) {
      question.unsaved = null;
    }
  },
});
</script>

<template>
  <c-confirm
    v-model:open="open"
    :title="endQuestion(question.unsaved ?? 0)"
    :confirm-label="t().endConfirm"
    @confirm="() => void confirmEnd()"
  />
</template>
