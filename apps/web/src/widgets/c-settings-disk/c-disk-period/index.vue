<script setup lang="ts">
import { TRASH_AFTER_DAYS } from '@onart/contracts';
import { computed } from 'vue';

import { useSettingsReadOnly } from '../../../entities/settings/index.ts';
import { CSegmented, CSettingRow } from '../../../shared/ui/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { usePeriod } from './use-period.ts';

/**
 * `<c-disk-period />` — the first row under the head block of «Дисковий простір»: «Спорожняти кошики самі» and its period, a segmented well «Ніколи | 7 | 30 | 90 днів» (`storage.trashAfterDays`; never by default). A pick is ONE
 * `settings.set` through the action history; a refusal puts the value back and says «Не збережено». Another device without the right «Налаштування» reads the period as a fact. The page places it.
 */
const period = usePeriod();
const readOnly = useSettingsReadOnly();
const words = () => w().web.widgets.cSettingsDisk.period;

const options = computed(() => [
  { value: 'never', label: w().common.never },
  ...TRASH_AFTER_DAYS.map((days) => ({ value: String(days), label: words().days(days) })),
]);
const shown = computed(
  () => options.value.find((one) => one.value === period.value.value)?.label ?? w().common.never,
);
</script>

<template>
  <c-setting-row
    v-if="readOnly"
    :title="words().title"
    :description="words().description"
    :value="shown"
    data-testid="disk-period"
  />
  <div v-else class="c-disk-period" data-testid="disk-period">
    <div class="c-disk-period__text">
      <span class="c-disk-period__title">{{ words().title }}</span>
      <span class="c-disk-period__description">{{ words().description }}</span>
    </div>
    <c-segmented
      :model-value="period.value.value"
      :options="options"
      :label="words().title"
      @update:model-value="period.pick($event)"
    />
  </div>
</template>

<style lang="sass" scoped>
// the text and the well share a row; a narrow window and the phone drop the well under the text
.c-disk-period
  display: flex
  flex-wrap: wrap
  align-items: center
  justify-content: space-between
  gap: space(2) space(3)
  +page-padding

.c-disk-period__text
  display: flex
  flex: 1 1 50%
  flex-direction: column
  gap: space(1)
  min-width: 0

.c-disk-period__title
  +text(label)

.c-disk-period__description
  +text(hint)
</style>
