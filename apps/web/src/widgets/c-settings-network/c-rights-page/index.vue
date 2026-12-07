<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { REMOTE_RIGHTS } from '@onart/contracts';
import { computed, onMounted, ref } from 'vue';

import {
  RIGHT_WORDS,
  RIGHTS_WORDS,
  useRemoteRights,
  useRightSwitches,
} from '../../../entities/settings/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import { CPage, CPageRow, CSettingRow, CSwitch } from '../../../shared/ui/index.ts';

import type { PageHeadSpec } from '../../../shared/ui/index.ts';
import type { ComponentPublicInstance } from 'vue';

/**
 * `<c-rights-page @back />` — the page of «Що можна з інших пристроїв», a second level of «Мережа» (a `c-page`: ← «Назад» [Esc], the title, then one row per right and the fact row of what
 * stays on this PC). Each right is a `c-setting-row` with a `c-switch` (title, one line of what it covers): «Генерувати й правити кадри», «Моделі», «Рушій», «Налаштування», «Видаляти назавжди».
 * A press is one `settings.set` of `remote.rights` and acts at once on every other device, no restart; the last row names what no right opens and has no control. On a device that is not this
 * PC the same rows show the rights as they stand, the switches disabled with «Лише з ПК»: the rights are this PC's to give. On the phone the settings bar has the «Назад», so the head draws none. Focus lands on ←.
 * Test ids: `rights-page`, `rights-back`, `rights-switch-<right>`, `rights-pc-only`.
 */
const emit = defineEmits<{ back: [] }>();

const { rights, onPc } = useRemoteRights();
const switches = useRightSwitches();
const phone = useMediaQuery(PHONE_QUERY);

const head = computed<PageHeadSpec>(() => ({
  testPrefix: 'rights',
  title: RIGHTS_WORDS.title,
  phone: phone.value,
}));

const root = ref<ComponentPublicInstance | null>(null);
onMounted(() => {
  root.value?.$el.querySelector('[data-rights-back]')?.focus();
});
</script>

<template>
  <c-page ref="root" :head="head" tabindex="-1" data-testid="rights-page" @back="emit('back')">
    <c-page-row v-for="right in REMOTE_RIGHTS" :key="right" :cells="1">
      <c-setting-row
        :title="RIGHT_WORDS[right].title"
        :description="RIGHT_WORDS[right].description"
      >
        <c-switch
          :label="RIGHT_WORDS[right].title"
          :model-value="onPc ? switches[right].on.value : rights[right]"
          :disabled="!onPc"
          :reason="w().common.pcOnly"
          :data-testid="`rights-switch-${right}`"
          @update:model-value="(value) => void switches[right].pickSwitch(value)"
        />
      </c-setting-row>
    </c-page-row>
    <c-page-row :cells="1">
      <c-setting-row
        :title="RIGHTS_WORDS.pcOnly.title"
        :description="RIGHTS_WORDS.pcOnly.description"
        data-testid="rights-pc-only"
      />
    </c-page-row>
  </c-page>
</template>
