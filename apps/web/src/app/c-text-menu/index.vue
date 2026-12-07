<script setup lang="ts">
import { computed } from 'vue';

import { CMenu } from '../../shared/ui/index.ts';
import { runTextAction, textMenu, textMenuEntries } from '../text-menu.ts';

/**
 * `<c-text-menu />` — a text field's right-click menu in the studio's own style (the user: «в полях
 * тоже можно добавить свое меню»): cut, copy, paste and select all, at the pointer. The root draws it
 * once; `app/native-menu.ts` opens it instead of the browser's menu.
 */
const entries = computed(() =>
  textMenu.field === null ? [] : textMenuEntries(textMenu.field, textMenu.start, textMenu.end),
);

function onAction(value: string): void {
  const field = textMenu.field;
  if (field !== null) {
    void runTextAction(field, value, textMenu.start, textMenu.end);
  }
}
</script>

<template>
  <c-menu
    v-model:open="textMenu.open"
    mode="action"
    :anchor="textMenu.point"
    :entries="entries"
    :min-width="200"
    @action="onAction"
  />
</template>
