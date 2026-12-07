<script setup lang="ts">
import CEnvironmentWay from '../c-environment-way/index.vue';

import type { InstallWay } from '@onart/contracts';

/**
 * `<c-environment-refusals :refusals="…" @folder="…" />` — why the installer refused to start, as short facts under
 * the button, and the way out of the first problem (`c-environment-way`). Draws nothing without a refusal. The parent places it.
 */
defineProps<{
  refusals: { lines: string[]; way: InstallWay | null };
}>();
defineEmits<{ folder: [] }>();
</script>

<template>
  <div v-if="refusals.lines.length > 0" class="c-environment-refusals">
    <p
      v-for="line in refusals.lines"
      :key="line"
      class="c-environment-refusals__text"
      role="alert"
      data-testid="env-refusal"
    >
      {{ line }}
    </p>
    <c-environment-way
      v-if="refusals.way !== null"
      :way="refusals.way"
      actions
      @folder="$emit('folder')"
    />
  </div>
</template>

<style lang="sass" scoped>
.c-environment-refusals
  display: flex
  flex-direction: column
  margin-top: space(3)

// the facts stand on the page's side inset
.c-environment-refusals__text
  +page-padding
  padding-block: 0
  +text(label)
</style>
