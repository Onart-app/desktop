<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { CDivider } from '../../../shared/ui/index.ts';
import CEngineLine from '../c-engine-line/index.vue';
import CEnvironmentHero from '../c-environment-hero/index.vue';

import type { useEngineView } from '../use-engine-view.ts';

/**
 * `<c-engine-rows :engine="engine" @folder />` — the two engines of «Локальний рушій» as rows of one form, ComfyUI then llama.cpp, drawn alike on the page and in the
 * first run's engine screen: each row (`c-engine-line`) is the engine's logo, name, version (or its state), what it does (or its flags once installed) and its own
 * button at the end; while it installs or has failed the progress line or the failure stands under that row only (`c-environment-hero`), and a hairline parts the rows.
 * `engine` is what `useEngineView` gives the parent. The parent places the rows in its block.
 */
const props = defineProps<{ engine: ReturnType<typeof useEngineView> }>();
const emit = defineEmits<{ folder: [] }>();
const about = (engine: 'comfy' | 'llama'): string =>
  w().web.entities.environment.engineAbout[engine];
</script>

<template>
  <template v-for="(line, at) in props.engine.lines.value" :key="line.engine">
    <c-divider v-if="at > 0" />
    <c-engine-line
      :engine="line.engine"
      :name="line.name"
      :view="line.view"
      :version="line.version"
      :latest="line.view.latest"
      :words="line.words"
      :words-hint="line.wordsHint"
      :about="about(line.engine)"
      :flags="line.flags"
      :readonly="props.engine.readOnly"
      :busy="props.engine.starting.value"
      @press="line.press"
      @stop="() => void props.engine.stop(line.engine)"
      @copy="() => void props.engine.copyReport(line.engine)"
    />
    <c-environment-hero :engine="line.engine" :view="line.view" @folder="emit('folder')" />
  </template>
</template>
