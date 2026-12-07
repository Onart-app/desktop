<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

import { CRootStepsList } from '../../../entities/settings/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import { CPage, CPageGroup, CPageRow } from '../../../shared/ui/index.ts';
import { rootPlatforms, rootStepsWords } from '../network-view.ts';

import type { PageHeadSpec } from '../../../shared/ui/index.ts';
import type { ComponentPublicInstance } from 'vue';

/**
 * `<c-root-steps-page @back />` — the page of «Як встановити», a second level of «Мережа» (a `c-page`, opened in place of the rows as the rights page is): the steps that make a phone trust the
 * studio's root, one group per platform (iPhone, Android) with its numbered steps and one line saying the menus' names may differ, then the foot (what to see after). The two groups
 * stand in one column on every width. The page only reads: nothing here acts, so it reads the same on the PC and on the phone. On the phone the settings bar has the «Назад», so the head
 * draws none. Focus lands on ←. Test ids: `root-steps-page`, `root-steps-back`, `root-steps-<platform>`, `root-steps-foot`.
 */
const emit = defineEmits<{ back: [] }>();

const words = () => rootStepsWords();
const phone = useMediaQuery(PHONE_QUERY);
const head = computed<PageHeadSpec>(() => ({
  testPrefix: 'root-steps',
  title: words().title,
  phone: phone.value,
}));

const root = ref<ComponentPublicInstance | null>(null);
onMounted(() => {
  root.value?.$el.querySelector('[data-root-steps-back]')?.focus();
});
</script>

<template>
  <c-page ref="root" :head="head" tabindex="-1" data-testid="root-steps-page" @back="emit('back')">
    <c-page-group v-for="platform in rootPlatforms()" :key="platform.id" :title="platform.title">
      <c-page-row list>
        <c-root-steps-list
          :steps="platform.steps"
          padded
          :data-testid="`root-steps-${platform.id}`"
        />
      </c-page-row>
      <c-page-row>
        <p class="c-root-steps-page__note">{{ platform.varies }}</p>
      </c-page-row>
    </c-page-group>
    <c-page-row>
      <p class="c-root-steps-page__foot" data-testid="root-steps-foot">{{ words().foot }}</p>
    </c-page-row>
  </c-page>
</template>

<style lang="sass" scoped>
.c-root-steps-page__note,
.c-root-steps-page__foot
  margin: 0
  +text(body, 3)
</style>
