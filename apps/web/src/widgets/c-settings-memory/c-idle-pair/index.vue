<script setup lang="ts">
import { CPageRow } from '../../../shared/ui/index.ts';
import { IDLE_CELLS, IDLE_DEFAULTS, idleRange } from '../memory-view.ts';
import CIdleCell from '../c-idle-cell/index.vue';

import type { useMemory } from '../use-memory.ts';

/**
 * `<c-idle-pair :memory="memory" />` — the two idle sliders of «Локальний рушій», «У RAM після простою» and «Вивантажити після простою», as two blocks that
 * stand as cells of the row they are put in (a `c-page-row :cells="2"`, or the ceilings' grid of `c-caps-pair`, whose classes on them set them in its second column).
 */
defineProps<{
  /** The section's state (`useMemory()`): the idle times and the pick. */
  memory: ReturnType<typeof useMemory>;
}>();
</script>

<template>
  <c-page-row class="c-caps-pair__idle">
    <c-idle-cell
      :label="IDLE_CELLS.toRam"
      :minutes="memory.idle.toRam()"
      :range="idleRange('toRam', memory.idle.out())"
      :default-minutes="IDLE_DEFAULTS.toRam"
      data-testid="memory-idle-to-ram"
      @pick="(minutes) => memory.pickIdle('toRam', minutes)"
    />
  </c-page-row>
  <c-page-row class="c-caps-pair__idle c-caps-pair__low">
    <c-idle-cell
      :label="IDLE_CELLS.out"
      :minutes="memory.idle.out()"
      :range="idleRange('out', memory.idle.toRam())"
      :default-minutes="IDLE_DEFAULTS.out"
      data-testid="memory-idle-out"
      @pick="(minutes) => memory.pickIdle('out', minutes)"
    />
  </c-page-row>
</template>
