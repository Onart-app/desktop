<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import CMemoryEngine from '../c-memory-engine/index.vue';
import CMemoryGroup from '../c-memory-group/index.vue';

import type { EnginePanel } from '../../../../entities/memory/index.ts';

/**
 * `<c-memory-engines :diffusion :language @act @settings />` — the memory window's group «Рушії»: the groups' own head (no switch, nothing
 * at its right) over two rows of the engine's block, «Дифузія» (ComfyUI: its version and mark, the gear and the start or stop button) and
 * «Мова» (llama.cpp: its build and mark, the gear alone). Both gears open «Локальний рушій». The parent runs the acts.
 */
defineProps<{ diffusion: EnginePanel; language: EnginePanel }>();
const emit = defineEmits<{ act: []; settings: [] }>();
</script>

<template>
  <c-memory-group :title="w().web.entities.memory.engines.title" :mode="null" :can-flip="false">
    <li class="c-memory-engines__row">
      <c-memory-engine :panel="diffusion" @act="emit('act')" @settings="emit('settings')" />
    </li>
    <li class="c-memory-engines__row">
      <c-memory-engine kind="language" :panel="language" @settings="emit('settings')" />
    </li>
  </c-memory-group>
</template>

<style lang="sass" scoped>
.c-memory-engines__row
  display: block
</style>
