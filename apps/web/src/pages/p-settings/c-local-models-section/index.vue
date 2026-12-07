<script setup lang="ts">
import { computed } from 'vue';

import { useLocalTypeStore } from '../../../entities/local-models/index.ts';
import { CSettingsHelpers } from '../../../widgets/c-settings-helpers/index.ts';
import { CSettingsLlm } from '../../../widgets/c-settings-llm/index.ts';
import { CSettingsLoras } from '../../../widgets/c-settings-loras/index.ts';
import { CSettingsModels } from '../../../widgets/c-settings-models/index.ts';

/**
 * The «Локальні моделі» section of the settings modal: every catalog of models kept on this PC under one tab. The catalog of the chosen type fills the body as it was built (the image models, the LoRAs, the
 * assistant's, or one of the helper kinds), and its head starts with the type select, which is where the type is chosen (`useLocalTypeStore`, kept for the window). The page assembles the four widgets, which never import each other;
 * each draws the type select in its own head, in every state it has, so the type can always be changed. Test ids: the chosen catalog's own (`settings-models`, `settings-loras`, `settings-llm`, `settings-helpers`).
 */
const store = useLocalTypeStore();
const widget = computed(() => {
  switch (store.type) {
    case 'models':
      return CSettingsModels;
    case 'loras':
      return CSettingsLoras;
    case 'llm':
      return CSettingsLlm;
    default:
      return CSettingsHelpers;
  }
});
</script>

<template>
  <component :is="widget" />
</template>
