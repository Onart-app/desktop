<script setup lang="ts">
import { ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CButton, CIcon } from '../../../shared/ui/index.ts';
import CActRow from '../c-act-row/index.vue';
import CReportAsk from '../c-report-ask/index.vue';
import { useReport } from '../use-report.ts';

/**
 * `<c-report-row />` — the support report's row, the last of «Застосунок»: its title and what the file is for, and «Експорт» at the right; a press opens the ask that lists what the file will hold (`c-report-ask`), and its «Експорт»
 * writes it. While the studio gathers it the button stays lit and busy and the bar shows the bytes done; the line then names the file and, on this PC, ends with «Показати в теці»; on another device the browser
 * downloads it and the line says so. A device without the settings right reads the title and the fact and has no button.
 */
const report = useReport();
const button = ref<{ $el: HTMLElement } | null>(null);
const words = () => w().web.features.transfer;
</script>

<template>
  <div data-testid="settings-report">
    <c-act-row
      :title="words().report.title"
      :facts="[words().report.sub]"
      :line="report.line.value"
      :reveal="report.canReveal.value"
      @reveal="report.reveal()"
    >
      <c-button
        v-if="report.allowed.value"
        ref="button"
        compact
        quiet
        :busy="report.running.value"
        :disabled="report.running.value"
        data-testid="report-export"
        @click="report.press(button?.$el ?? null)"
      >
        <c-icon name="save" />{{ words().exportAct }}
      </c-button>
    </c-act-row>
    <c-report-ask
      v-if="report.ask.value !== null"
      v-model:folder="report.ask.value.folder"
      :anchor="report.ask.value.anchor"
      :rows="report.rows.value"
      :sum="report.sum.value"
      :typed="report.typed"
      :ready="report.ready.value"
      :busy="report.ask.value.busy"
      @confirm="report.confirm()"
      @close="report.close()"
    />
  </div>
</template>
