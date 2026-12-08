<script setup lang="ts">
import { computed } from 'vue';

import { useWizardStore, wizardRecord } from '../../../../entities/environment/index.ts';
import { useSettingsNav } from '../../../../features/settings-nav/index.ts';
import { CActRow } from '../../../../features/transfer/index.ts';
import { w } from '../../../../shared/i18n/index.ts';
import { CButton } from '../../../../shared/ui/index.ts';

/**
 * `<c-first-run-row />` — the first-run window's row in «Застосунок»: its name over how it stands in this browser (done, skipped, or not ended yet — the window's own record), «Відкрити» at the right. The press closes the settings
 * (the window stands aside while they are open) and opens the window on its first screen, as at the first start; closing it again changes only the status under the name.
 */
const wizard = useWizardStore();
const nav = useSettingsNav();
const words = () => w().web.pages.pSettings.firstRun;

const status = computed(() => {
  // the record follows the window: it is read again when the window opens or closes
  void wizard.step;
  return words().status[wizardRecord()];
});

function open(): void {
  nav.close();
  wizard.show('local');
}
</script>

<template>
  <c-act-row fit :title="words().name" :facts="[status]" data-testid="settings-first-run">
    <c-button quiet compact data-testid="first-run-open" @click="open">
      {{ w().web.features.frameActions.rows.open }}
    </c-button>
  </c-act-row>
</template>
