<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { useFrameStore } from '../../../entities/frame/index.ts';
import { useWizardStore } from '../../../entities/environment/index.ts';
import { CLOUD_SECTION } from '../../../entities/local-models/index.ts';
import { useSettingsNav } from '../../../features/settings-nav/index.ts';
import { useEngineAct } from '../../../shared/lib/index.ts';
import { CButton, CTooltip } from '../../../shared/ui/index.ts';

import type { EmptyStep } from '../use-gallery-says.ts';

/**
 * `<c-gallery-empty-step :step />` — the one button an empty project offers on the PC while something stops its first frame
 * (`EmptyStep`): the engine's download (the first run's engine screen) or, on a PC with no video card, «Підключити сервер» («Хмарні моделі»),«Встановити <модель> (NGB) і згенерувати» (the panel
 * fetches the model's files and sends its frame: the `install-model` intent) or the catalog of image models where a model is chosen.
 * It is the one filled button of the empty state, as tall as the add door's beside it. `hint` is what stops the frame («Рушій не встановлено: …»), said
 * by its tooltip instead of a line over it. The parent places it in the empty state.
 */
const props = defineProps<{ step: EmptyStep; hint?: string | undefined }>();

const button = ref<{ $el?: HTMLElement } | null>(null);
const target = computed(() => button.value?.$el ?? null);

const frames = useFrameStore();
const firstRun = useWizardStore();
const settings = useSettingsNav();
const pc = useEngineAct();

/** The word, and what the press does, by step; the engine's step is the act that fits this PC (`useEngineAct`): the download, or the servers for a PC with no video card. */
const act = computed(() => {
  const { step } = props;
  if (step.kind === 'engine') {
    return pc.act === 'download'
      ? { label: w().common.engineDownload, run: () => firstRun.show() }
      : { label: w().common.connectServer, run: () => settings.open('other', CLOUD_SECTION) };
  }
  if (step.kind === 'install') {
    return { label: step.label, run: () => frames.emit({ kind: 'install-model' }) };
  }
  return { label: w().common.sectionImageModels, run: () => settings.open('other', 'models') };
});
</script>

<template>
  <c-button
    ref="button"
    class="c-gallery-empty-step"
    :data-testid="`gallery-step-${step.kind}`"
    @click="act.run()"
  >
    {{ act.label }}
    <c-tooltip :target="target" :text="hint ?? ''" />
  </c-button>
</template>

<style lang="sass" scoped>
// on the phone the step is a 48 px target, as the add door's beside it
.c-gallery-empty-step
  +phone(height, size(touch-target))
</style>
