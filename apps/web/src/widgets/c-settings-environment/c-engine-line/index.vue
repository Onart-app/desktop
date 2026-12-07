<script setup lang="ts">
import { CEngineRow } from '../../../shared/ui/index.ts';
import CEngineEnd from '../c-engine-end/index.vue';
import CEnvironmentFlags from '../c-environment-flags/index.vue';

import type { EnvironmentView } from '../../../entities/environment/index.ts';

/**
 * `<c-engine-line engine="llama" name="llama.cpp" :view="view" :version="…" :latest :words :about :flags :readonly :busy @press @stop @copy />` — one
 * engine's row of the engine block with everything that stands on it, the same for both engines: the logo, the name, the version with its
 * mark or the words of its state (`c-engine-row`), the line under the name (the flags while the engine is installed, `c-environment-flags`; else what the engine does, `about`),
 * and the button at the end (`c-engine-end`): its download with the size, «Зупинити», «Повторити», the white «Оновити рушій». The parent places it.
 */
defineProps<{
  engine: 'comfy' | 'llama';
  name: string;
  view: EnvironmentView;
  version?: string | null | undefined;
  latest: boolean;
  words?: string | null | undefined;
  /** What the words mean, as their tooltip. */
  wordsHint?: string | null | undefined;
  /** What the engine does: the line under the name while no flags stand there. */
  about: string;
  /** The flags line stands under the name (the engine is there). */
  flags: boolean;
  readonly: boolean;
  /** A start is on its way: the button waits. */
  busy: boolean;
}>();
const emit = defineEmits<{ press: []; stop: []; copy: [] }>();
</script>

<template>
  <c-engine-row
    :engine="engine"
    :name="name"
    :version="version"
    :latest="latest"
    :words="words"
    :words-hint="wordsHint"
  >
    <template #sub>
      <c-environment-flags v-if="flags" :engine="engine" :readonly="readonly" />
      <p v-else class="c-engine-line__about" :data-testid="`${engine}-about`">{{ about }}</p>
    </template>
    <template #end>
      <c-engine-end
        :view="view"
        :engine="engine"
        :busy="busy"
        @press="emit('press')"
        @stop="emit('stop')"
        @copy="emit('copy')"
      />
    </template>
  </c-engine-row>
</template>

<style lang="sass" scoped>
// the engine's line under its name, in the tone of the flags line beside it
.c-engine-line__about
  margin: 0
  +text(label)
</style>
