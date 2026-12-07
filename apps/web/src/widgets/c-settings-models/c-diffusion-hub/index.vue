<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { hubFamilyName, hubFileRows } from '../../../entities/diffusion/index.ts';
import { licenseFact } from '../../../shared/lib/index.ts';
import { CDivider, CHubDownloads, CHubSection, CSettingRow } from '../../../shared/ui/index.ts';

import type { DiffusionDetail } from '@onart/contracts';
import type { HubFileGroup } from '../../../shared/ui/index.ts';

/**
 * `<c-diffusion-hub :detail="detail" />` — what a Hugging Face repo's page has beside the card: «Файли» (the repo's model files, the biggest first, each with how it
 * fits this PC and what it takes, and, on a file that cannot run, its reason; the press that installs is the card's status row) and, once a file runs, «Родина»
 * — the family its graph is, and the licence of that family beside the repo's own, said in the page's last row (a finetune inherits it). Test ids: `diffusion-repo-files`, `diffusion-hub`, `diffusion-hub-family`,
 * `diffusion-hub-family-license`.
 */
const t = () => w().web.widgets.cSettingsModels;
const props = defineProps<{ detail: DiffusionDetail }>();

const groups = computed<HubFileGroup[]>(() => [
  {
    key: 'files',
    title: t().files,
    prefix: 'diffusion-repo',
    files: hubFileRows(props.detail),
  },
]);

const hub = computed(() => props.detail.hub);
const family = computed(() => (hub.value === undefined ? undefined : hubFamilyName(hub.value)));
/** The family's licence is said where it differs from the repo's: its class or its name. */
const familyLicense = computed(() => {
  const own = props.detail.familyLicense;
  const repo = props.detail.license;
  return own === undefined || (own.name === repo.name && own.commercial === repo.commercial)
    ? null
    : licenseFact(own.name, own.commercial, own.url);
});
</script>

<template>
  <div class="c-diffusion-hub" data-testid="diffusion-hub">
    <c-hub-downloads test-prefix="diffusion-hub" :groups="groups" />
    <template v-if="family !== undefined && hub?.state === 'runs'">
      <c-divider />
      <c-hub-section :title="t().family" :divider="false">
        <c-setting-row
          :title="t().name"
          :value="family"
          :hint="t().familyRule"
          data-testid="diffusion-hub-family"
        />
        <c-setting-row
          v-if="familyLicense !== null"
          :title="t().license"
          :value="familyLicense.word"
          :hint="familyLicense.hint"
          data-testid="diffusion-hub-family-license"
        />
      </c-hub-section>
    </template>
  </div>
</template>
