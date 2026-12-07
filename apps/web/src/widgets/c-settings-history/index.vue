<script setup lang="ts">
import { HISTORY_DEPTH } from '@onart/contracts';

import { useSettingsReadOnly } from '../../entities/settings/index.ts';
import { CPageRow, CSettingRow, CSettingsGate, CSlider } from '../../shared/ui/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useHistoryDepth } from './use-history-depth.ts';

/**
 * The «Дій в історії» row of the «Застосунок» section: how many acts the window's journal keeps, a slider from
 * 15 to 200 (50 by default). A move is ONE `settings.set` 300 ms after the last one; lowering it drops the oldest rows of the journal
 * at once and silently. The slider is one block row (`c-page-row`: the page's insets, so beside «Масштаб», a stepper cell of the same insets, the hairline between them has the same gap on both sides). Another device reads the value as a fact row until its right «Налаштування» is on. The page places it.
 */
const t = () => w().web.widgets.cSettingsHistory;
const history = useHistoryDepth();
const readOnly = useSettingsReadOnly();
</script>

<template>
  <c-settings-gate
    :pending="history.settings.isPending.value"
    :failed="history.settings.isError.value"
  >
    <div class="c-settings-history" data-testid="settings-history">
      <c-setting-row
        v-if="readOnly"
        :title="t().depth"
        :value="String(history.stored.value)"
        data-testid="history-depth"
      />
      <c-page-row v-else>
        <c-slider
          v-model="history.depth.value"
          :label="t().depth"
          :min="HISTORY_DEPTH.min"
          :max="HISTORY_DEPTH.max"
          :default-value="HISTORY_DEPTH.default"
          data-testid="history-depth"
        />
      </c-page-row>
    </div>
  </c-settings-gate>
</template>
