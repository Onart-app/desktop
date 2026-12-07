<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import {
  chosenFamily,
  FAMILY_AUTO,
  familyChoices,
  localFacts,
} from '../../../entities/diffusion/index.ts';
import { useSettingActs } from '../../../shared/api/index.ts';
import { useSettingsReadOnly } from '../../../entities/settings/index.ts';
import { formatFileSize } from '../../../shared/lib/index.ts';
import {
  CCellSelect,
  CDivider,
  CHubSection,
  CSettingRow,
  showToast,
} from '../../../shared/ui/index.ts';

import type { DiffusionLocal } from '@onart/contracts';

/**
 * `<c-diffusion-local :id="id" :local="local" :runnable="true" :bytes="bytes" />` — «Файл» on the page of a model file of the user's own (a row of provider `local`): the facts the page has instead of a
 * picture and «Відкрити сторінку» — the file, its folder, its size (only for a file that cannot run: the others have it in the status row), the file's own word for what it is (when its header has one) and the family with how it is known («прочитано з файлу», «обрано вами»,
 * «типовий граф») — and, where the family is not settled for sure (reading failed, only the key names matched, he chose, or several entries share the file's shape), the select «Родина»
 * (one `settings.set` of `models.families`, live; «Автоматично» takes his choice back). `runnable` is whether the row has no reason (a file that cannot run says «не обрано» until a family is). Another
 * device than this PC reads the facts and has no select. Test ids: `diffusion-local`, `diffusion-local-<file|folder|size|own|family>`, `diffusion-local-select`.
 */
const t = () => w().web.widgets.cSettingsModels;
const props = defineProps<{
  id: string;
  local: DiffusionLocal;
  runnable: boolean;
  /** The file's size, said here only when the page has no status row (a file that cannot run). */
  bytes?: number | undefined;
}>();

const acts = useSettingActs();
// the family is a setting: another device picks it while its right «Налаштування» is on
const readOnly = useSettingsReadOnly();

const facts = computed(() => localFacts(props.local, props.runnable));
const entries = computed(() => (readOnly.value ? null : familyChoices(props.local)));
const chosen = computed(() => {
  const value = chosenFamily(props.local);
  return value === FAMILY_AUTO ? null : value;
});

/** One `settings.set` of the family: the entry, `generic`, or `null` to take the choice back. A refusal is a toast. */
async function choose(value: string | readonly string[] | null): Promise<void> {
  if (typeof value !== 'string') {
    return;
  }
  try {
    await acts.act(
      { models: { families: { [props.id]: value === FAMILY_AUTO ? null : value } } },
      t().familyChanged,
    );
  } catch {
    showToast({ text: t().notSaved, failed: true });
  }
}
</script>

<template>
  <div class="c-diffusion-local" data-testid="diffusion-local">
    <c-hub-section :title="t().file" :divider="false">
      <c-setting-row
        :title="t().name"
        :value="facts.file"
        :hint="facts.file"
        data-testid="diffusion-local-file"
      />
      <c-setting-row
        :title="t().folder"
        :value="facts.folder"
        data-testid="diffusion-local-folder"
      />
      <c-setting-row
        v-if="bytes !== undefined"
        :title="t().size"
        :value="formatFileSize(bytes)"
        data-testid="diffusion-local-size"
      />
      <c-setting-row
        v-if="facts.own !== undefined"
        :title="t().fileNote"
        :value="facts.own"
        data-testid="diffusion-local-own"
      />
      <c-divider v-if="facts.hasFamily" />
      <c-setting-row
        v-if="facts.hasFamily && entries === null"
        :title="t().family"
        :value="facts.family"
        :description="facts.how"
        data-testid="diffusion-local-family"
      />
      <c-setting-row
        v-else-if="facts.hasFamily && entries !== null"
        :title="t().family"
        :description="facts.how"
        data-testid="diffusion-local-family"
      >
        <c-cell-select
          inline
          filled
          align="end"
          :label="t().family"
          :empty-text="facts.family"
          :model-value="chosen"
          :entries="entries"
          data-testid="diffusion-local-select"
          @update:model-value="choose"
        />
      </c-setting-row>
    </c-hub-section>
  </div>
</template>
