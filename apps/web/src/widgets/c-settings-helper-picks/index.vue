<script setup lang="ts">
import { computed } from 'vue';

import {
  gridDescription,
  gridTitle,
  GRID_WORDS,
  useHelperPicks,
} from '../../entities/helpers/index.ts';
import { useSettings } from '../../entities/settings/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useSettingsReadOnly } from '../../entities/settings/index.ts';
import { CPage, CPageRow, CSegmented, CSettingRow, CSettingsGate } from '../../shared/ui/index.ts';
import CDecoderCell from './c-decoder-cell/index.vue';
import CHelperCell from './c-helper-cell/index.vue';

import type { DegridMode } from '@onart/contracts';

/**
 * The helper models' picks of «Локальний рушій» (they stand where the «Чіткі превʼю» row stood): one row of four cells split by thin vertical
 * hairlines — «Збільшення», «Очищення» and «Вирізка фону» (`c-helper-cell`: the installed models of the kind) and «Декодер превʼю» (`c-decoder-cell`: «Вимкнено»,
 * «Авто») — and under it the row of its own «Прибирати сітку після збільшення» with its one line and «Авто | Завжди | Ніколи» (`helpers.degrid`; «Авто» acts on
 * the models known for the grid). Every pick is one `settings.set`; the catalog of the models is «Допоміжні моделі». The form follows the device and its right «Налаштування», not the width:
 * another device reads the values and changes nothing until the right is on. The two rows are the rows of a `c-page` of their own (the layer draws the hairlines and insets); the widget itself brings no hairline above it, so the engine block's fill parts it from the section's rows. The page places it.
 */
const settings = useSettings();
const actions = useHelperPicks();
const phone = useSettingsReadOnly();
const degrid = computed<DegridMode>(() => settings.data.value?.helpers?.degrid ?? 'auto');
const GRID_OPTIONS = (Object.keys(GRID_WORDS) as DegridMode[]).map((mode) => ({
  value: mode,
  label: GRID_WORDS[mode],
}));
</script>

<template>
  <c-settings-gate :pending="settings.isPending.value" :failed="settings.isError.value">
    <c-page data-testid="settings-helper-picks">
      <c-page-row :cells="4">
        <c-helper-cell kind="upscaler" :label="w().common.upscale" :phone="phone" />
        <c-helper-cell kind="restorer" :label="w().common.restorer" :phone="phone" />
        <c-helper-cell kind="cutout" :label="w().common.cutout" :phone="phone" />
        <c-decoder-cell :phone="phone" />
      </c-page-row>
      <c-page-row :cells="1">
        <c-setting-row
          :title="gridTitle()"
          :description="gridDescription()"
          :value="phone ? GRID_WORDS[degrid] : undefined"
          data-testid="helper-degrid"
        >
          <c-segmented
            :label="gridTitle()"
            :options="GRID_OPTIONS"
            :model-value="degrid"
            data-testid="helper-degrid-control"
            @update:model-value="(mode) => void actions.setDegrid(mode as DegridMode)"
          />
        </c-setting-row>
      </c-page-row>
    </c-page>
  </c-settings-gate>
</template>
