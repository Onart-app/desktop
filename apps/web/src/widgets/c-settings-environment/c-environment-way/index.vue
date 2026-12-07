<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { WAY_WORDS } from '../../../entities/environment/index.ts';
import { CButton } from '../../../shared/ui/index.ts';

import type { InstallWay } from '@onart/contracts';

/**
 * `<c-environment-way :way="…" :actions="…" @folder="…" />` — the way out of a failed or refused install: its line in the tertiary
 * tone («Звільніть місце на диску й повторіть») and, for a way that is a folder, «Обрати теку» on the right edge of the line, which
 * asks the parent to open the place where the engine's folder is changed. «Повторити» is the hero's own button, so `retry` has no line.
 * `actions` false (a device that is not this PC) draws the line and no button. Draws nothing for a way without a line. The parent places it.
 */
const props = defineProps<{ way: InstallWay; actions: boolean }>();
defineEmits<{ folder: [] }>();
</script>

<template>
  <div v-if="WAY_WORDS[props.way] !== null" class="c-environment-way" data-testid="env-way">
    <p class="c-environment-way__text">{{ WAY_WORDS[props.way] }}</p>
    <c-button
      v-if="props.way === 'other-folder' && props.actions"
      compact
      quiet
      data-testid="env-way-folder"
      @click="$emit('folder')"
    >
      {{ w().common.pickFolder }}
    </c-button>
  </div>
</template>

<style lang="sass" scoped>
.c-environment-way
  +act-line

.c-environment-way__text
  flex: 1 1 auto
  min-width: min-content
  +text(label)
</style>
