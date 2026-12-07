<script setup lang="ts">
import { computed, ref } from 'vue';

import {
  CRootStepsList,
  guideSteps,
  platformOf,
  rootStepsWords,
  useAddress,
} from '../../../entities/settings/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CButton, CIconButton, CModalBox, CSectionHeader } from '../../../shared/ui/index.ts';

import type { RootPlatform } from '../../../entities/settings/index.ts';

/**
 * `<c-cert-guide @close />` — the install guide of the studio's root on another device (a `c-modal-box`: the layer, the backdrop, Esc, Tab and the
 * focus given back are its). One primary button downloads the root from the studio; under it the steps of this device's platform (read from the
 * browser), the other platforms' steps folded below («Інші пристрої»), and the foot (what to see once the root is trusted). A platform the studio does not know
 * sees every platform's steps in sight. The steps are the «Як встановити» page's, from the same owner. Mount it only while it is open. Test ids: `cert-guide`,
 * `cert-guide-download`, `cert-guide-close`, `cert-guide-<platform>`, `cert-guide-others`.
 */
defineProps<{
  /** Where focus goes back on close; by default what had it when the guide opened. */
  returnTo?: Element | null | undefined;
}>();
const emit = defineEmits<{ close: [] }>();

const { downloadRoot } = useAddress();
const platform = platformOf({
  userAgent: navigator.userAgent,
  touchPoints: navigator.maxTouchPoints,
});
// the steps carry words: read inside a computed, so a language change redraws them
const steps = computed(() => guideSteps(platform));
const foldedOpen = ref(false);
const words = computed(() => rootStepsWords());
const groups = computed<readonly RootPlatform[]>(() => [
  ...steps.value.open,
  ...(foldedOpen.value ? steps.value.folded : []),
]);
</script>

<template>
  <c-modal-box
    :label="words.title"
    size="sheet"
    :return-to="returnTo"
    backdrop-testid="cert-guide-backdrop"
    data-testid="cert-guide"
    @close="emit('close')"
  >
    <div class="c-cert-guide">
      <div class="c-cert-guide__head">
        <h2 class="c-cert-guide__title">{{ words.title }}</h2>
        <c-icon-button
          icon="close"
          :label="w().web.shared.ui.close"
          :kbd="shortcutKeys('control.back')"
          data-testid="cert-guide-close"
          @click="emit('close')"
        />
      </div>
      <c-button data-testid="cert-guide-download" @click="downloadRoot">
        {{ w().web.widgets.cSettingsNetwork.root.download }}
      </c-button>
      <section
        v-for="platform in groups"
        :key="platform.id"
        class="c-cert-guide__group"
        :data-testid="`cert-guide-${platform.id}`"
      >
        <h3 class="c-cert-guide__platform">{{ platform.title }}</h3>
        <c-root-steps-list :steps="platform.steps" />
        <p class="c-cert-guide__note">{{ platform.varies }}</p>
      </section>
      <c-section-header
        v-if="steps.folded.length > 0"
        :label="w().web.widgets.cCertInstall.others"
        :open="foldedOpen"
        data-testid="cert-guide-others"
        @toggle="foldedOpen = !foldedOpen"
      />
      <p class="c-cert-guide__note" data-testid="cert-guide-foot">{{ words.foot }}</p>
    </div>
  </c-modal-box>
</template>

<style lang="sass" scoped>
// the guide: the head, the one primary button, then the steps of each platform one under another
.c-cert-guide
  display: flex
  flex-direction: column
  gap: space(3)
  +page-padding

.c-cert-guide__head
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)

.c-cert-guide__title
  margin: 0
  +text(label)

.c-cert-guide__group
  display: flex
  flex-direction: column
  gap: space(2)

.c-cert-guide__platform
  margin: 0
  +text(label, 2)

.c-cert-guide__note
  margin: 0
  +text(body, 3)
</style>
