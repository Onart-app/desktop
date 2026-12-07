<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { notificationDot, useNotificationStore } from '../../../shared/lib/index.ts';
import CBarDot from '../c-bar-dot/index.vue';
import CBarListStatus from '../c-bar-list-status/index.vue';
import CNotificationsPopover from '../c-notifications-popover/index.vue';
import { NOTIFICATIONS_WORDS } from '../notifications-labels.ts';

/**
 * `<c-notifications-status />` — the top bar's notifications icon, fourth in the group after the queue, the downloads and the action
 * history: the `notifications` bell alone in a 32 px square (`c-bar-list-status`), the trigger of the notifications popover
 * (`c-notifications-popover`). No number: a count says nothing. The icon is dimmed while the list is empty and at rest once it holds
 * notifications; the box lights and the icon is drawn filled while the popover is open. A dot at its top right (`c-bar-dot`) is red
 * while a failed row stands (opening the list does not clear it, deleting the row does) and white while only unread notices are
 * left; opening the list reads the notices. The tooltip is «Сповіщення». It is drawn on the phone too (the popover is then the bottom
 * sheet) and never gives way when the bar narrows. The parent places it.
 */
const store = useNotificationStore();
const filled = computed(() => store.rows.length > 0);
const dot = computed(() => notificationDot(store.rows));

const open = ref(false);
// an open list has shown what it holds, including a notice that arrives while it is open
watch(
  [open, () => store.rows],
  () => {
    if (open.value) {
      store.read();
    }
  },
  { immediate: true },
);
</script>

<template>
  <c-bar-list-status
    v-model:open="open"
    icon="notifications"
    :label="NOTIFICATIONS_WORDS.title"
    :filled="filled"
    testid="notifications"
  >
    <c-bar-dot :dot="dot" />
    <template #popover="{ anchor }">
      <c-notifications-popover v-model:open="open" :anchor="anchor" />
    </template>
  </c-bar-list-status>
</template>
