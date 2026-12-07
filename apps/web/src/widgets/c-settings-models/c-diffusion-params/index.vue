<script setup lang="ts">
import {
  CCellSelect,
  CPage,
  CPageGroup,
  CPageRow,
  CRecommendedSlider,
} from '../../../shared/ui/index.ts';
import { paramPatch } from '../../../entities/diffusion/index.ts';
import { useParamDrafts } from '../use-param-drafts.ts';
import CParamProfile from './c-param-profile/index.vue';
import CParamWords from './c-param-words/index.vue';

import type { ParamChoice, ParamRows } from '../../../entities/diffusion/index.ts';
import type { ModelParamsPatch } from '@onart/contracts';
import type { ParamsRefusal } from '../use-model-params.ts';

/**
 * `<c-diffusion-params :rows="rows" :phone="false" :commit="commit" />` — the «Параметри» section of a catalog model's page, once the model is whole on disk (the pattern of `c-llm-params`): the model's own values over the manifest's recommended ones. «CFG», and «Семплер» / «Планувальник» where the model offers a
 * choice, are shared by all profiles; then per built-in profile (`c-param-profile`: «Ескіз», «Стандарт», «Деталь», as the parameters panel says them) «Кроки» and «Розмір».
 * The recommended value is marked and is what a reset returns to, on every control: a slider's notch is a dim line (drawn as ticks at the edges where it would cross the label), a
 * sampler's or scheduler's recommended row wears the crown in its menu (`samplingEntries`, the panel's menu); a departed slider value reads primary; a double-click or Backspace on a slider and Backspace or Delete
 * on a sampler or scheduler returns to it. A slider's value is its own draft (`useParamDrafts`), committed 300 ms after the last move through `commit` with only that key (a refusal
 * puts the slider back on the value in force; a move still waiting when the card closes is sent, not dropped). A pick of a sampler or scheduler is committed at once. The studio
 * stores only departures and the change is live: the next task and the panel's profiles follow. A model that is not whole on disk (the studio cannot run it) has no section, so `rows` is always there. On a phone the values are words (`c-param-words`), no controls. Test ids: `diffusion-params`,
 * `diffusion-slider-<key>`, `diffusion-choice-<key>`, `diffusion-param-<key>` (the phone's words).
 */
const props = defineProps<{
  rows: ParamRows;
  phone: boolean;
  /** Sends one patch of the model's own values; null when it went through, else the kind of refusal. */
  commit: (patch: ModelParamsPatch) => Promise<ParamsRefusal | null>;
}>();

const { drafts, move } = useParamDrafts(() => props.rows, props.commit);

/** Backspace or Delete on a focused sampler or scheduler returns it to the recommended one, as on a slider; nothing when it already is. */
function reset(one: ParamChoice): void {
  if (one.value !== one.recommended) {
    void props.commit(paramPatch(one.key, one.recommended));
  }
}

function choose(
  key: 'sampler' | 'scheduler',
  value: string | readonly string[] | null,
  current: string,
): void {
  if (typeof value === 'string' && value !== current) {
    void props.commit(paramPatch(key, value));
  }
}
</script>

<template>
  <c-page data-testid="diffusion-params" data-diffusion-params>
    <c-page-row v-if="phone"><c-param-words :rows="rows" /></c-page-row>
    <template v-else>
      <c-page-row>
        <c-recommended-slider
          :model-value="drafts[rows.cfg.key] ?? rows.cfg.value"
          :spec="rows.cfg"
          :recommended="rows.cfg.recommended"
          :data-testid="`diffusion-slider-${rows.cfg.key}`"
          @update:model-value="(value) => move('cfg', value)"
        />
      </c-page-row>
      <c-page-row v-if="rows.choices.length > 0" :cells="rows.choices.length > 1 ? 2 : 1">
        <c-cell-select
          v-for="one in rows.choices"
          :key="one.key"
          :model-value="one.value"
          :label="one.label"
          :entries="one.entries"
          :data-testid="`diffusion-choice-${one.key}`"
          @update:model-value="(value) => choose(one.key, value, one.value)"
          @keydown.delete.self="() => reset(one)"
        />
      </c-page-row>
      <c-page-group
        v-for="profile in rows.profiles"
        :key="profile.name"
        :title="profile.label"
        :data-testid="`diffusion-profile-${profile.name}`"
      >
        <c-param-profile :profile="profile" :drafts="drafts" @move="move" />
      </c-page-group>
    </template>
  </c-page>
</template>
