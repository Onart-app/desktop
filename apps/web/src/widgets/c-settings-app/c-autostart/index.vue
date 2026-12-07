<script setup lang="ts">
import { PRODUCT_NAME } from '@onart/contracts';

import { w } from '../../../shared/i18n/index.ts';
import { CPageRow, CSettingRow, CSettingsGate, CSwitch } from '../../../shared/ui/index.ts';
import { useAutostart } from '../use-autostart.ts';

/**
 * «Запускати разом із Windows», a shell-only cell of the «Застосунок» section: a `c-setting-row` with a one-line description and a `c-switch` that shows what Windows has (read again on window focus) and is hidden where the shell has no login item (the left cell
 * of its row then takes the row). A refusal goes under the row in words. The page sets it as the right half of the row of «Клавіші однією літерою».
 */
const autostart = useAutostart();
const text = () => w().web.widgets.cSettingsApp;
</script>

<template>
  <c-settings-gate :pending="autostart.query.isPending.value" :failed="false">
    <c-page-row v-if="autostart.available.value" :cells="1">
      <c-setting-row
        :title="text().autostart.title"
        :description="text().autostart.description(PRODUCT_NAME)"
        data-testid="app-autostart"
      >
        <c-switch
          :label="text().autostart.title"
          :model-value="autostart.on.value"
          data-testid="app-autostart-switch"
          @update:model-value="(value) => void autostart.pick(value)"
        />
      </c-setting-row>
    </c-page-row>
  </c-settings-gate>
</template>
