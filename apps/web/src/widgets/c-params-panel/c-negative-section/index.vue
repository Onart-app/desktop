<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

import {
  insertSnippet,
  replaceFieldText,
  useComposer,
  useDraftStore,
} from '../../../features/compose/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { presetName } from '../../../shared/lib/index.ts';
import { CSectionHeader, CField } from '../../../shared/ui/index.ts';
import CPresetMenu from '../c-preset-menu/index.vue';

import type { Preset } from '@onart/contracts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * The negative prompt (ui-controls): a «+ / ×» header — opening enables it and moves cfg to
 * the profile's «with negative» value, closing disables it and keeps the text — and under it the
 * field, whose trailing slot holds the bookmark in every state (the header's right slot is the ×): its
 * menu (`c-preset-menu`) lists the saved negative sets and saves the field. A negative at cfg 1 does nothing: the header fades and says why.
 * A saved set inserts at the caret (and opens the section), «Замінити» replaces the field with «Скасувати».
 * `save()` stores the field as a set at once (Ctrl+S). `contains(target)` tells Ctrl+S whether the focus is in here.
 */
const composer = useComposer();
const draft = useDraftStore();

const field = ref<InstanceType<typeof CField> | null>(null);
const menu = ref<InstanceType<typeof CPresetMenu> | null>(null);
const body = ref<HTMLElement | null>(null);

const dim = computed(() => draft.negativeOn && draft.cfg === 1);
const hint = computed(() =>
  dim.value ? t().negativeDead : draft.negativeOn ? t().negativeOff : t().negativeOn,
);

async function insert(preset: Preset, replace: boolean): Promise<void> {
  composer.setNegative(true);
  await nextTick();
  if (replace) {
    replaceFieldText('negative', preset.text, presetName(preset));
    return;
  }
  const end = draft.negative.length;
  const out = insertSnippet(
    draft.negative,
    preset.text,
    field.value?.caret() ?? { start: end, end },
  );
  draft.negative = out.text;
  await nextTick();
  field.value?.setCaret(out.caret);
}

defineExpose({
  save: () => menu.value?.save(),
  contains: (target: EventTarget | null): boolean =>
    target instanceof Node && body.value?.contains(target) === true,
});
</script>

<template>
  <div v-if="composer.info.value?.supports.negative" class="c-negative-section">
    <c-section-header
      :label="t().negative"
      :open="draft.negativeOn"
      :dim="dim"
      :hint="hint"
      @toggle="composer.setNegative(!draft.negativeOn)"
    />
    <div v-if="draft.negativeOn" ref="body" class="c-negative-section__body">
      <c-field
        ref="field"
        v-model="draft.negative"
        :placeholder="t().negativePlaceholder"
        multiline
        :rows="1"
        :muted="dim"
        :clear-row="false"
      >
        <template #trailing>
          <c-preset-menu
            ref="menu"
            kind="negative"
            @insert="(preset, replace) => void insert(preset, replace)"
          />
        </template>
      </c-field>
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-negative-section
  display: flex
  flex-direction: column
  gap: space(2)
  min-width: 0

.c-negative-section__body
  display: flex
  flex-direction: column
  gap: space(2)
  min-width: 0
</style>
