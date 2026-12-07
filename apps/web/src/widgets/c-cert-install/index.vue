<script setup lang="ts">
import { ref } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { CButton, CIcon, CTooltip } from '../../shared/ui/index.ts';
import { noticeShown } from './cert-view.ts';
import CCertGuide from './c-cert-guide/index.vue';
import { useCertState } from './use-cert-state.ts';

/**
 * `<c-cert-install />` — the one-line notice at the top of the studio's main screen on another device over https whose browser does not trust the studio's
 * root (or cannot say): the warning mark, the fact and «Встановити сертифікат», which opens the install guide (`c-cert-guide`). It is gone once the root reads trusted, and
 * is never drawn on the studio's own PC or over plain http. While the measure has not answered nothing is drawn. The page places it (a row under the top bar). Test ids:
 * `cert-notice`, `cert-install-open`.
 */
const { state } = useCertState();
const guideOpen = ref(false);
const mark = ref<HTMLElement | null>(null);
</script>

<template>
  <div v-if="noticeShown(state)" class="c-cert-install" role="status" data-testid="cert-notice">
    <span ref="mark" class="c-cert-install__mark">
      <c-icon name="alert" />
      <span class="c-cert-install__text">{{ w().web.widgets.cCertInstall.notice }}</span>
      <c-tooltip :target="mark" :text="w().web.widgets.cCertInstall.notice" />
    </span>
    <c-button compact quiet data-testid="cert-install-open" @click="guideOpen = true">
      {{ w().web.widgets.cCertInstall.install }}
    </c-button>
    <c-cert-guide v-if="guideOpen" @close="guideOpen = false" />
  </div>
</template>

<style lang="sass" scoped>
// one line under the top bar: the mark, the fact (it gives way first), the button
.c-cert-install
  display: flex
  align-items: center
  gap: space(3)
  min-width: 0
  +surface(bar)
  +hairline(bottom)

// the fact is the mark's tooltip and its accessible name: the line itself is the mark and the button
.c-cert-install__mark
  display: flex
  flex: none
  align-items: center

.c-cert-install__text
  +sr-only
</style>
