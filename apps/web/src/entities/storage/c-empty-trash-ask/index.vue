<script setup lang="ts">
import { w, f } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { CConfirm } from '../../../shared/ui/index.ts';

import type { useEmptyTrash } from '../use-empty-trash.ts';

/**
 * `<c-empty-trash-ask :ask="empty.ask" />` — the question before the trashes are emptied (`useEmptyTrash`): their frames are deleted for good and the question says what it frees.
 * «Спорожнити» answers the call that asked; «Скасувати», Esc and a press outside are a no. The page that offers the act draws it once.
 */
const props = defineProps<{
  ask: ReturnType<typeof useEmptyTrash>['ask'];
}>();

const open = computed({
  get: () => props.ask.open.value,
  set: props.ask.setOpen,
});
</script>

<template>
  <c-confirm
    v-model:open="open"
    :title="w().web.entities.storage.emptyTitle(f().gb(ask.subject.value))"
    :confirm-label="w().web.entities.storage.emptyConfirm"
    @confirm="ask.confirm()"
  />
</template>
