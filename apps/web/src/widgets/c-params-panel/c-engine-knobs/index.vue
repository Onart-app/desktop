<script setup lang="ts">
import { computed } from 'vue';

import { offersChoice, samplingEntries } from '../../../entities/diffusion/index.ts';
import { ownChoice, useComposer, useDraftStore } from '../../../features/compose/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CCellSelect } from '../../../shared/ui/index.ts';

import type { SamplingKind } from '../../../entities/diffusion/index.ts';
import type { MenuEntry } from '../../../shared/ui/index.ts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * «Зображення» of «Детальніше»: «Семплер | Планувальник» as select cells, each only when the
 * model offers a choice (cfg lives beside «Кроки»). The model's own choice (the first it lists, which the request
 * leaves out) wears the crown and stands first, then what else suits the model, then the engine's other names under a head. Once the
 * cell departs from it the menu ends with «Як у моделі: …», the way back (a select has no track for a notch, so the mark and the
 * reset are the menu's).
 */
const composer = useComposer();
const draft = useDraftStore();

/** The menu of a cell (`samplingEntries`), ending with the way back once `current` departs from the model's pick. */
const entriesOf = (kind: SamplingKind, current: string | null): MenuEntry[] => {
  const info = composer.info.value;
  return info === undefined || !offersChoice(kind === 'sampler' ? info.samplers : info.schedulers)
    ? []
    : samplingEntries(info, kind, current);
};

const samplers = computed(() => entriesOf('sampler', draft.sampler));
const schedulers = computed(() => entriesOf('scheduler', draft.scheduler));
const single = computed(() => samplers.value.length === 0 || schedulers.value.length === 0);

function pick(name: 'sampler' | 'scheduler', value: string | readonly string[] | null): void {
  if (typeof value === 'string') {
    draft[name] = value;
  }
}

/** Puts a cell back on the model's own choice. */
function reset(name: 'sampler' | 'scheduler'): void {
  const own = composer.info.value === undefined ? null : ownChoice(composer.info.value, name);
  if (own !== null) {
    draft[name] = own;
  }
}
</script>

<template>
  <div class="c-engine-knobs">
    <div class="c-engine-knobs__row" :class="{ 'c-engine-knobs__row_single': single }">
      <c-cell-select
        v-if="samplers.length > 0"
        :label="t().sampler"
        :entries="samplers"
        :model-value="draft.sampler"
        @update:model-value="pick('sampler', $event)"
        @action="reset('sampler')"
      />
      <c-cell-select
        v-if="schedulers.length > 0"
        class="c-engine-knobs__next"
        :label="t().scheduler"
        align="end"
        :entries="schedulers"
        :model-value="draft.scheduler"
        @update:model-value="pick('scheduler', $event)"
        @action="reset('scheduler')"
      />
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-engine-knobs
  min-width: 0

.c-engine-knobs__row
  display: grid
  +cell-tracks
  +hairline(top)
  // the cell at the body's right edge (the last one) ends where the other
  // sections' trailing controls end (--scroll-pad-end)
  :deep(.c-cell-select:last-child)
    padding-right: var(--scroll-pad-end, #{space(4)})

.c-engine-knobs__row_single
  grid-template-columns: minmax(0, 1fr)

.c-engine-knobs__next
  +hairline(left)
</style>
