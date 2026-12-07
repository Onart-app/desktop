<script setup lang="ts">
import { LOOK_LANGUAGES, LOOK_THEMES } from '@onart/contracts';
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { lookState, pickLook } from '../../../shared/lib/index.ts';
import { CCellSelect, CPage, CPageRow, showToast } from '../../../shared/ui/index.ts';
import { languageRow, themeRow } from '../look-view.ts';

import type { Look } from '@onart/contracts';

/**
 * The device's look, the one row at the head of «Застосунок» (`languageRow`, `themeRow`): «Мова» and «Тема», each a `c-cell-select`
 * in a cell of one two-cell `c-page-row` (a thin vertical hairline between them; they stack on a narrow panel). They are the device's own, so they work on the phone too (no `settings.set`, no lock). A pick applies
 * at once and is kept by the device (`pickLook`); one that could not be kept leaves the select where it was and says «Не збережено».
 * The page places it.
 */
const language = computed(() => languageRow(lookState()));
const theme = computed(() => themeRow(lookState()));

/** Picks `field` = `value`; a refusal says so, and the select (which shows the look in force) stays as it was. */
async function pick(field: keyof Look, value: unknown): Promise<void> {
  const known: readonly unknown[] = field === 'language' ? LOOK_LANGUAGES : LOOK_THEMES;
  if (!known.includes(value)) {
    return;
  }
  const next = { ...lookState().look, [field]: value } as Look;
  if (!(await pickLook(next))) {
    showToast({ text: w().web.widgets.cSettingsApp.look.notSaved, failed: true });
  }
}
</script>

<template>
  <c-page data-testid="settings-look">
    <c-page-row :cells="2">
      <c-cell-select
        :label="language.label"
        :entries="language.entries"
        :model-value="language.value"
        data-testid="look-language"
        @update:model-value="(value) => void pick('language', value)"
      />
      <c-cell-select
        :label="theme.label"
        :entries="theme.entries"
        :model-value="theme.value"
        data-testid="look-theme"
        @update:model-value="(value) => void pick('theme', value)"
      />
    </c-page-row>
  </c-page>
</template>
