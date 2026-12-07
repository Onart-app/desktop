<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { useSettingsReadOnly } from '../../entities/settings/index.ts';
import { CPageRow, CSettingRow, CSettingsGate, CSwitch } from '../../shared/ui/index.ts';
import { useSingleLetter } from './use-single-letter.ts';

/**
 * The «Клавіші однією літерою» row of the «Застосунок» section: a `c-setting-row` with its one-line description and a `c-switch`,
 * on by default. Off, no key of one letter or digit with no modifier acts, and the keys window, the menus and the tooltips show none. It
 * takes effect at once, in every window. Another device reads the value as a fact row until its right «Налаштування» is on. It is a row of the `c-page` it stands in (a page item: the page
 * draws the hairline above it) and the page places it.
 */
defineOptions({ pageItem: true });
const single = useSingleLetter();
const readOnly = useSettingsReadOnly();
const t = () => w().web.widgets.cSettingsKeys;
/** The row's title and its one-line description. */
const words = () => ({ title: t().title, description: t().description });
</script>

<template>
  <c-settings-gate
    :pending="single.settings.isPending.value"
    :failed="single.settings.isError.value"
  >
    <c-page-row :cells="1">
      <c-setting-row
        v-bind="words()"
        :value="readOnly ? w().common.onOffWord(single.on.value) : undefined"
        data-testid="settings-single-letter"
      >
        <c-switch
          :label="t().title"
          :model-value="single.on.value"
          data-testid="single-letter-switch"
          @update:model-value="(value) => void single.pickSwitch(value)"
        />
      </c-setting-row>
    </c-page-row>
  </c-settings-gate>
</template>
