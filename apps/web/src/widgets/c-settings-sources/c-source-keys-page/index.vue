<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { SOURCE_KEYS } from '@onart/contracts';
import { computed, onMounted, ref } from 'vue';

import { useSourceKeysPage, useStoredKeys } from '../../../entities/settings/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import { CPage, CPageRow } from '../../../shared/ui/index.ts';
import CSourceKeyCell from '../c-source-key-cell/index.vue';

import type { PageHeadSpec } from '../../../shared/ui/index.ts';
import type { ComponentPublicInstance } from 'vue';

/**
 * `<c-source-keys-page @back />` — the page of «Ключі джерел», a second level of «Хмарні моделі» (a `c-page`: ← «Назад» [Esc], the title, then two secret cells, one per source that takes a key: «Токен Hugging Face» and «Ключ Civitai»).
 * A key is an option, never a duty: with none stored a catalog lists what needs one with its download locked, and with one the download works. Each cell is `c-source-key-cell` (masked with an eye and its ✕, saved on leaving the field);
 * the key is the user's secret, so another device never reaches this page. Focus lands on the cell a «Додати ключ» asked for (the store's `focus`), else on ←. Test ids: `source-keys-page`, `source-keys-back`.
 */
const emit = defineEmits<{ back: [] }>();

const page = useSourceKeysPage();
const { isSet } = useStoredKeys();
const phone = useMediaQuery(PHONE_QUERY);

const head = computed<PageHeadSpec>(() => ({
  testPrefix: 'source-keys',
  title: w().web.shared.lib.hubWords.sourceKeysTitle,
  phone: phone.value,
}));

const root = ref<ComponentPublicInstance | null>(null);
onMounted(() => {
  if (page.focus === null) {
    root.value?.$el.querySelector('[data-source-keys-back]')?.focus();
  }
});
</script>

<template>
  <c-page ref="root" :head="head" tabindex="-1" data-testid="source-keys-page" @back="emit('back')">
    <c-page-row v-for="name in SOURCE_KEYS" :key="name" :cells="1">
      <c-source-key-cell
        :name="name"
        :stored="isSet(name)"
        :focus="page.focus === name ? page.focusTick : 0"
      />
    </c-page-row>
  </c-page>
</template>
