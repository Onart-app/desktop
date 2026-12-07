<script setup lang="ts">
import { ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CFacts, CProgress, CTooltip } from '../../../shared/ui/index.ts';
import CEnvironmentWay from '../c-environment-way/index.vue';

import type { EnvironmentView } from '../../../entities/environment/index.ts';

/**
 * `<c-environment-hero :view="view" :engine="engine" @folder />` — what stands under an engine's row while it installs, updates or has failed (the first run and
 * «Локальний рушій» draw the same): while it runs, one progress line — a `c-progress` bar across the row and under it the step's word (or the open file
 * with its size, «Завантаження: torch, 1,7GB») on the left, the bytes of the whole install and the percent on the right («1,2 з 4,1GB | 29%»);
 * the step's count and heading, uv's package count and the latest note are the line's tooltip. After a failure, the failure in words (its typed reason, else the
 * studio's own line, whole on the screen) with its way out (`c-environment-way`); the meta line when jobs wait. The row's own button, «Зупинити»,
 * «Повторити» and the report's copy icon stand in the row (`c-engine-end`). The parent places it under the row; `engine` names whose it is, for the testids (both engines' lines can stand on one page).
 */
const props = withDefaults(
  defineProps<{
    view: EnvironmentView;
    engine?: 'comfy' | 'llama';
  }>(),
  { engine: 'comfy' },
);
const emit = defineEmits<{ folder: [] }>();
const prefix = props.engine === 'llama' ? 'llama' : 'env';

const run = ref<HTMLElement | null>(null);
const why = ref<HTMLElement | null>(null);
</script>

<template>
  <div class="c-environment-hero" data-testid="env-under">
    <template v-if="view.run !== null">
      <c-progress
        class="c-environment-hero__bar"
        :value="view.run.value"
        :label="w().web.widgets.cSettingsEnvironment.installProgress"
        :data-testid="`${prefix}-bar`"
      />
      <div ref="run" class="c-environment-hero__run" role="status" :data-testid="`${prefix}-run`">
        <span class="c-environment-hero__label" :data-testid="`${prefix}-step`">{{
          view.run.label
        }}</span>
        <c-facts
          v-if="view.run.figures.length > 0"
          class="c-environment-hero__figures"
          :parts="view.run.figures"
          :data-testid="`${prefix}-figures`"
        />
        <c-tooltip :target="run" :text="view.run.hint ?? ''" />
      </div>
    </template>
    <p v-if="view.meta !== null" class="c-environment-hero__meta" :data-testid="`${prefix}-meta`">
      {{ view.meta }}
    </p>
    <p
      v-if="view.reason !== null"
      class="c-environment-hero__meta c-environment-hero__reason"
      :data-testid="`${prefix}-reason`"
    >
      {{ view.reason }}
    </p>
    <template v-if="view.failure !== null">
      <p
        v-if="view.failure.why !== null"
        ref="why"
        class="c-environment-hero__meta"
        :data-testid="`${prefix}-failure`"
      >
        {{ view.failure.why }}
        <c-tooltip :target="why" :text="view.hint ?? ''" />
      </p>
      <c-environment-way :way="view.failure.way" :actions="view.pc" @folder="emit('folder')" />
    </template>
  </div>
</template>

<style lang="sass" scoped>
// one group under the row: the bar across the row's width (12 below the row, the block's own gap), then the lines 4 apart
// the group is drawn only when it has something to say, so a row at rest keeps the height it had
.c-environment-hero
  display: flex
  flex-direction: column
  align-items: stretch
  gap: space(1)

.c-environment-hero:empty
  display: none

.c-environment-hero__bar
  +status-line(group-bar)

// the step's word on the left edge, the bytes and the percent on the right edge, one aligned line
.c-environment-hero__run
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  +status-line(meta)
  +status-line(group-meta)

.c-environment-hero__label
  flex: 1 1 auto
  min-width: 0
  +truncate

.c-environment-hero__figures
  flex: none

.c-environment-hero__meta
  +status-line(meta)
  +status-line(group-meta)

// the studio's own words about the failure, whole and selectable
.c-environment-hero__reason
  overflow-wrap: anywhere
  user-select: text
</style>
