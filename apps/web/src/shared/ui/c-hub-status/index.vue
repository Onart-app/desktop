<script setup lang="ts">
import CFacts from '../c-facts/index.vue';
import CIconButton from '../c-icon-button/index.vue';
import CIcon from '../icons/c-icon/index.vue';

import type { IconName } from '../icons/registry.ts';

/**
 * `<c-hub-status test-prefix="lora" :parts="['133 LoRA', 'оновлено о 14:20']" :refusal="null" />` — a hub catalog's status line: how fresh the list is as `c-facts` in the tertiary tone, keeping its height before it has words, and under it, after a
 * refused download, the reason as one fact line in the secondary tone (`role="alert"`). With `alert` the line itself is a failure (a helper that did not start): the secondary tone (on `alertParts` only, when the line has other groups), the alert icon in the danger tone and `role="alert"`, so a
 * screen reader announces it. `c-catalog-rows` places it under the head's
 * hairline, heading the list, with the 12 px above and below that a head row has. `action` is the one icon button at the line's end that mends the state the line
 * reports (a failed start: retry; a `reason` refuses it and is its tooltip); it stands over the line's padding, so the line does not grow when it appears, and says `action` when pressed.
 * Test ids: `<test-prefix>-status`, `-refusal` and `-action`.
 */
defineProps<{
  testPrefix: string;
  parts: readonly string[];
  refusal: string | null;
  alert?: boolean;
  /** Which parts the failure is (the assistant's group of a line that also says the list's freshness); the whole line without it. */
  alertParts?: { from: number; count: number } | undefined;
  action?: { icon: IconName; label: string; reason?: string | undefined } | null | undefined;
}>();
const emit = defineEmits<{ action: [] }>();
</script>

<template>
  <div class="c-hub-status">
    <div class="c-hub-status__line" :class="{ 'c-hub-status__line_action': action != null }">
      <c-icon v-if="alert === true" class="c-hub-status__alert" name="alert" />
      <c-facts
        :parts="parts"
        :marks="alert === true ? (alertParts?.count ?? parts.length) : 0"
        :marks-from="alertParts?.from ?? 0"
        :role="alert === true ? 'alert' : undefined"
        :wrap="alert === true"
        :fit="alert !== true"
        :data-testid="`${testPrefix}-status`"
      />
      <c-icon-button
        v-if="action != null"
        class="c-hub-status__action"
        :icon="action.icon"
        :label="action.label"
        :reason="action.reason"
        :data-testid="`${testPrefix}-status-action`"
        @click="emit('action')"
      />
    </div>
    <p
      v-if="refusal !== null"
      class="c-hub-status__refusal"
      role="alert"
      :data-testid="`${testPrefix}-refusal`"
    >
      {{ refusal }}
    </p>
  </div>
</template>

<style lang="sass" scoped>
.c-hub-status
  display: flex
  flex-direction: column
  min-height: lh(1)
  padding: space(3) space(4)
  +text(label, 3)

// a failed status: the alert icon in the danger tone beside the plain facts
.c-hub-status__line
  display: flex
  align-items: flex-start
  gap: space(2)
  min-width: 0

// the action stands over the line's end, centred on it: it takes no height of its own, and the facts leave its room
.c-hub-status__line_action
  position: relative
  padding-right: size(icon-btn)

.c-hub-status__action
  position: absolute
  top: 50%
  right: 0
  transform: translateY(-50%)

.c-hub-status__alert
  +alert-icon
  width: size(icon-sm)
  height: size(icon-sm)

// a refusal reads a tone up from the status
.c-hub-status__refusal
  margin: 0
  +tone(2)
</style>
