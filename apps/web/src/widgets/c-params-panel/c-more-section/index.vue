<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

import {
  departedKnobs,
  departedOf,
  helperDepartedOf,
  ownChoice,
  useComposer,
  useDraftStore,
  useHelperSampling,
} from '../../../features/compose/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CSectionHeader, CSegmented } from '../../../shared/ui/index.ts';
import CEngineKnobs from '../c-engine-knobs/index.vue';
import CHelperKnobs from '../c-helper-knobs/index.vue';
import CModelKnobs from '../c-model-knobs/index.vue';
import CTuningCells from '../c-tuning-cells/index.vue';
const t = () => w().web.widgets.cParamsPanel;

/**
 * «Детальніше»: the knobs rarely moved under a «+ / ×» header, closed by default; what was opened stays
 * open. Two tabs in a segmented well inside the section: «Зображення» («Кроки», «Сила промту» and «Сид» of `c-tuning-cells`, then the sampler and scheduler,
 * `c-engine-knobs`, then the model's own knobs, `c-model-knobs`) and «Асистент» (the prompt helper's five sampling values, `c-helper-knobs`). A tab shows only when it has something (a model
 * is in use; the helper is a model the studio runs itself) and the section is not drawn when neither
 * does. The well is drawn when both tabs are, or when «Асистент» is alone, so its sliders are never taken for image settings.
 * Closed, the head's label brightens when a knob departs from the model's own and its tooltip names them (the label never changes). The tab the user is on is
 * kept while the section lives. Opening it scrolls the panel to the section's end, so what opened below the fold is seen.
 */
const composer = useComposer();
const draft = useDraftStore();
const helper = useHelperSampling();
const root = ref<HTMLElement | null>(null);

type Tab = 'image' | 'helper';

const tabs = computed<{ value: Tab; label: string }[]>(() => {
  const info = composer.info.value;
  return [
    ...(info === undefined
      ? []
      : [{ value: 'image' as const, label: w().web.entities.workspace.look.icons.image }]),
    ...(helper.base.value === undefined
      ? []
      : [{ value: 'helper' as const, label: w().common.assistant }]),
  ];
});
const picked = ref<Tab>('image');
/** The tab on show: the user's pick while it has something, else the first that has. */
const tab = computed<Tab>(() =>
  tabs.value.some((one) => one.value === picked.value)
    ? picked.value
    : (tabs.value[0]?.value ?? 'image'),
);
const wellOn = computed(() => tabs.value.length > 1 || tab.value === 'helper');

/** What departs from the model's own, by name: the sampler and scheduler, then the helper's values. */
const departed = computed(() => {
  const info = composer.info.value;
  const choice = composer.choice.value;
  const knobs = choice === undefined ? undefined : departedOf(composer.panel.value, choice);
  return [
    ...(knobs?.steps === true ? [w().web.entities.frame.params.steps] : []),
    // the strength knob is drawn only when the model has a range for it
    ...(knobs?.cfg === true && info?.cfg !== undefined && info.cfg.max > info.cfg.min
      ? [w().web.entities.frame.params.cfg]
      : []),
    ...(draft.seedFixed ? [w().web.entities.frame.params.seed] : []),
    ...(info !== undefined && draft.sampler !== null && draft.sampler !== ownChoice(info, 'sampler')
      ? [t().sampler]
      : []),
    ...(info !== undefined &&
    draft.scheduler !== null &&
    draft.scheduler !== ownChoice(info, 'scheduler')
      ? [t().scheduler]
      : []),
    ...(info === undefined ? [] : departedKnobs(info, draft.params, composer.mode.value?.mode)),
    ...helperDepartedOf(draft),
  ];
});
/** Closed, the head is lit by a departed knob and its tooltip names them. */
const marked = computed(() => !draft.detailsOpen && departed.value.length > 0);
const headHint = computed(() =>
  marked.value ? t().departed(departed.value.join(', ')) : undefined,
);

/** Opens or closes the section; opened, the panel scrolls to its end once the knobs are drawn. */
async function toggle(): Promise<void> {
  draft.detailsOpen = !draft.detailsOpen;
  if (draft.detailsOpen) {
    await nextTick();
    root.value?.scrollIntoView({ block: 'end' });
  }
}

function pick(value: string): void {
  if (value === 'image' || value === 'helper') {
    picked.value = value;
  }
}
</script>

<template>
  <section v-if="tabs.length > 0" ref="root" class="c-more-section">
    <div class="c-more-section__head">
      <c-section-header
        :label="t().details"
        :hint="headHint"
        :lit="marked"
        :open="draft.detailsOpen"
        @toggle="() => void toggle()"
      />
    </div>
    <template v-if="draft.detailsOpen">
      <div v-if="wellOn" class="c-more-section__tabs">
        <c-segmented
          :model-value="tab"
          :options="tabs"
          :label="t().details"
          layout="row"
          data-testid="details-tabs"
          @pick="pick"
        />
      </div>
      <template v-if="tab === 'image'">
        <c-tuning-cells />
        <c-engine-knobs />
        <c-model-knobs />
      </template>
      <c-helper-knobs v-else :sampling="helper" />
    </template>
  </section>
</template>

<style lang="sass" scoped>
.c-more-section
  min-width: 0

.c-more-section__head
  padding: space(2) var(--scroll-pad-end, #{space(4)}) space(2) space(4)

// the well of the tabs, over the tab's cells: the items share its width at the desktop's control height, a thumb's on the phone
.c-more-section__tabs
  padding: 0 var(--scroll-pad-end, #{space(4)}) space(2) space(4)

.c-more-section__tabs :deep(.c-segmented)
  display: flex
  width: 100%

.c-more-section__tabs :deep(.c-segmented__item)
  flex: 1
  +phone
    height: size(touch-target)
</style>
