<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { MAINTENANCE_MESSAGE_MAX } from '@onart/contracts';

import { portFieldListeners } from '../../../shared/lib/index.ts';
import { CField, CPageRow } from '../../../shared/ui/index.ts';
import CAgentSwitch from '../c-agent-switch/index.vue';

/**
 * `<c-agent-maintenance :on="on" v-model:message="text" @pick="…" @commit="…" />` — «Обслуговування» of the «Агент» section: a row of two cells like the MCP row above it — the section's switch row (`c-agent-switch`, «Агенти не запускають
 * генерацій») | «Повідомлення» (the user's message to the agents, the clear ✕ inside, at most `MAINTENANCE_MESSAGE_MAX`
 * characters). The field is there in both states, so nothing moves when the switch flips, and the user can write the message before he
 * turns the switch on. The message commits when focus leaves the field or on Enter (`commit`), never on each key. `readonly`
 * (another device, where `settings.set` is not allowed) draws the switch's value as text and the message as it is. It is a
 * row of the `c-page` it stands in (its root is `c-page-row`, a page item), so the switch lands at the same x as «MCP-сервер»'s and the message under «Порт».
 */
const t = () => w().web.widgets.cSettingsAgent;
defineProps<{
  on: boolean;
  readonly?: boolean;
}>();
defineOptions({ pageItem: true });
const message = defineModel<string>('message', { required: true });
const emit = defineEmits<{ pick: [on: boolean]; commit: [] }>();

const { onKeydown, onFocusOut } = portFieldListeners(() => {
  emit('commit');
  return false;
});
</script>

<template>
  <c-page-row :cells="2" data-testid="agent-maintenance">
    <c-agent-switch
      :title="t().maintenance.title"
      :description="t().maintenance.description"
      testid="agent-maintenance-switch"
      :on="on"
      :readonly="readonly"
      @pick="(value) => emit('pick', value)"
    />
    <c-field
      v-model="message"
      cell
      :label="t().maintenance.message"
      :placeholder="t().maintenance.none"
      :clear-label="t().maintenance.clearMessage"
      :maxlength="MAINTENANCE_MESSAGE_MAX"
      :readonly="readonly"
      data-testid="agent-maintenance-message"
      @focusout="onFocusOut"
      @keydown="onKeydown"
    />
  </c-page-row>
</template>
