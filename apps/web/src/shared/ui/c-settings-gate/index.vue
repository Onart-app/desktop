<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import CHubWait from '../c-hub-wait/index.vue';
import CIcon from '../icons/c-icon/index.vue';

/**
 * `<c-settings-gate :pending="q.isPending.value" :failed="q.isError.value">…</c-settings-gate>` — what a
 * settings section says before it has its data: «…» while the settings load, an icon and
 * «Бекенд не відповідає» when the studio does not answer, and the section itself (the default slot) otherwise.
 * One look for every section; the parent places it. The two lines stand on the page layer's insets (`+page-padding`: its side inset and a row's 12 above and below, the same as a row's), no padding of their own. `pendingText` is for a wait that is long and has a reason (a catalog's list on the
 * network, «Перевірка файлів»: the first read of the model roots): it draws the running bar centred in the page under that line
 * (`c-hub-wait`) in place of the «…». The `head` slot stands over the wait and over the failure (a section whose head must stay: the type select of «Локальні моделі»), not over the section itself, which has its own.
 */
withDefaults(
  defineProps<{
    /** The settings are on their way. */
    pending: boolean;
    /** The studio did not answer. */
    failed: boolean;
    /** What a long wait says over its bar, instead of «…». */
    pendingText?: string | undefined;
  }>(),
  { pendingText: undefined },
);
defineSlots<{ head?: () => unknown; default?: () => unknown }>();
</script>

<template>
  <slot v-if="pending || failed" name="head" />
  <c-hub-wait
    v-if="pending && pendingText !== undefined"
    :text="pendingText"
    data-testid="settings-loading"
  />
  <p v-else-if="pending" class="c-settings-gate__note" data-testid="settings-loading">{{ '…' }}</p>
  <div v-else-if="failed" class="c-settings-gate__error" role="alert" data-testid="settings-error">
    <c-icon class="c-settings-gate__icon" name="offline" />
    <span>{{ w().common.backendSilent }}</span>
  </div>
  <slot v-else />
</template>

<style lang="sass" scoped>
.c-settings-gate__note
  +page-padding
  +text(body, 3)

.c-settings-gate__error
  display: flex
  align-items: center
  gap: space(2)
  +page-padding
  +text(body, 2)

.c-settings-gate__icon
  +alert-icon
</style>
