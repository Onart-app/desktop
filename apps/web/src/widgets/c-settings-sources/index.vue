<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { computed } from 'vue';

import { useSourceKeysPage, useStoredKeys } from '../../entities/settings/index.ts';
import { isLoopbackHost, storedKeysLine } from '../../shared/lib/index.ts';
import { CIconButton, CPageRow, CSettingRow, CSettingsGate } from '../../shared/ui/index.ts';

/**
 * The «Ключі джерел» row of the «Хмарні моделі» section: a `c-setting-row` with the title, the sources whose key is stored («Hugging Face, Civitai», else «Не додано») and
 * a gear that opens the keys page (`c-source-keys-page`) in place of the section's groups, through the store `useSourceKeysPage` (the page is drawn by the section's own page, since a widget never
 * imports a sibling). A key is the user's secret, set from this PC only: another device sees the row as a fact with no gear. It is a row of the `c-page` it stands in (a page item: the page draws the hairline above it). Test ids: `settings-source-keys`, `source-keys-open`.
 */
defineOptions({ pageItem: true });
const keys = useStoredKeys();
const page = useSourceKeysPage();
const onPc = isLoopbackHost(window.location.hostname);
const line = computed(() => storedKeysLine(keys.stored.value));
</script>

<template>
  <c-settings-gate :pending="keys.settings.isPending.value" :failed="keys.settings.isError.value">
    <c-page-row :cells="1">
      <c-setting-row
        :title="w().web.shared.lib.hubWords.sourceKeysTitle"
        :description="line"
        data-testid="settings-source-keys"
      >
        <c-icon-button
          v-if="onPc"
          icon="settings"
          :label="w().web.shared.lib.hubWords.sourceKeysTitle"
          data-testid="source-keys-open"
          @click="page.show()"
        />
      </c-setting-row>
    </c-page-row>
  </c-settings-gate>
</template>
