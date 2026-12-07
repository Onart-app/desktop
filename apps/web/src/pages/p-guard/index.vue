<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';

import { PRODUCT_NAME } from '@onart/contracts';

import { CButton, CDivider, CField, COnartMark } from '../../shared/ui/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useGuard } from './use-guard.ts';

/**
 * The guard page at `/guard`: what another device meets while the studio has a password and the device has not
 * entered it. The Onart wordmark (still, no intro), one password field, one button, one line under the field for a wrong
 * password or a wait — nothing else, no login, no username. Enter sends the password too. A right one
 * goes on to the page the device was heading for. On the PC itself it never shows: the studio does not hold it, and the page
 * passes it straight on. The page owns no server state; `use-guard.ts` talks to the studio's two open calls.
 */
const guard = useGuard();
const field = ref<InstanceType<typeof CField> | null>(null);

// the keyboard is for the password: focus lands in the field once the form is drawn
watch(guard.shown, async (now) => {
  if (now) {
    await nextTick();
    field.value?.focus();
  }
});
</script>

<template>
  <main class="p-guard" data-testid="guard">
    <!-- the wordmark is the title; the name «Onart» is its text, visually hidden -->
    <h1 class="p-guard__mark">
      <c-onart-mark size="splash" />
      <span class="p-guard__name">{{ PRODUCT_NAME }}</span>
    </h1>
    <div v-if="guard.shown.value" class="p-guard__form" data-testid="guard-form">
      <c-divider />
      <c-field
        ref="field"
        v-model="guard.password.value"
        cell
        secret
        :clearable="false"
        :label="w().web.pages.pGuard.field"
        data-testid="guard-password"
        @input="guard.edit"
        @keydown.enter.prevent="() => void guard.submit()"
      />
      <c-divider />
      <p class="p-guard__line" role="alert" data-testid="guard-line">{{ guard.line.value }}</p>
      <c-button
        class="p-guard__button"
        :disabled="!guard.canSubmit.value"
        :busy="guard.busy.value"
        data-testid="guard-submit"
        @click="() => void guard.submit()"
      >
        {{ w().web.pages.pGuard.button }}
      </c-button>
    </div>
  </main>
</template>

<style lang="sass" scoped>
// the wordmark over the form, centred on the app's surface; the form is as wide as the guard column
.p-guard
  display: flex
  flex-direction: column
  align-items: center
  justify-content: center
  gap: space(8)
  min-height: vh(page)
  padding: space(4)
  +surface(gallery)
  color: text-ink(1)

.p-guard__mark
  display: flex
  margin: 0
  color: text-ink(1)

.p-guard__name
  +sr-only

.p-guard__form
  display: flex
  flex-direction: column
  width: 100%
  max-width: size(guard-w)

// one line, always its height, so the button does not move when a refusal comes or goes
.p-guard__line
  margin: 0
  padding: space(2) space(4) 0
  min-height: lh(1)
  +text(label, 2)

.p-guard__button
  margin-top: space(3)
</style>
