<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { CPageRow, CSettingRow, CSwitch } from '../../../shared/ui/index.ts';

/**
 * `<c-cloud-use-row :title :note :active :read-only test-id @use />` — the switch row of a server's or a service's page that gives it the assistant or the «Модель» menu: on sends `use`; the one in use
 * stands on, disabled (another one's switch moves it). On another device it reads as a fact («Увімкнено» / «Вимкнено»).
 */
defineProps<{
  title: string;
  /** The row's one-line description. */
  note: string;
  /** This one is the one in use. */
  active: boolean;
  readOnly?: boolean | undefined;
  /** The switch's test id. */
  testId: string;
}>();
const emit = defineEmits<{ use: [] }>();
defineOptions({ pageItem: true });
</script>

<template>
  <c-page-row :cells="1">
    <c-setting-row
      :title="title"
      :description="readOnly ? undefined : note"
      :value="readOnly ? w().common.onOffWord(active) : undefined"
    >
      <c-switch
        :model-value="active"
        :disabled="active"
        :label="title"
        :data-testid="testId"
        @update:model-value="(on) => on && emit('use')"
      />
    </c-setting-row>
  </c-page-row>
</template>
