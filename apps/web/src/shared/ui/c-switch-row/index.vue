<script setup lang="ts">
import CPageRow from '../c-page/c-page-row/index.vue';
import CSettingRow from '../c-setting-row/index.vue';
import CSwitch from '../c-switch/index.vue';

/**
 * `<c-switch-row v-model="on" title="Витрати агентів" description="…" test-id="cloud-agents-spend" />` — a switch setting on a `c-page` row of
 * its own: the page row (one cell) holding a `c-setting-row` whose trailing control is a `c-switch` named by the title. `value` makes it the
 * fact row (a device that cannot change the setting reads it, `c-setting-row`'s read form) and the switch is not drawn. Test ids: `<test-id>`
 * on the row, `<test-id>-switch` on the switch.
 */
defineProps<{
  /** The setting's title; also the switch's accessible name. */
  title: string;
  /** One short line saying what the setting does. */
  description?: string | undefined;
  /** The setting as a fact in the words of the state: the row is read-only and draws no switch. */
  value?: string | undefined;
  /** The row's test id; the switch takes it with `-switch`. */
  testId: string;
}>();

/** Whether the setting is on. */
const model = defineModel<boolean>({ default: false });
</script>

<template>
  <c-page-row :cells="1">
    <c-setting-row :title="title" :description="description" :value="value" :data-testid="testId">
      <c-switch v-model="model" :label="title" :data-testid="`${testId}-switch`" />
    </c-setting-row>
  </c-page-row>
</template>
