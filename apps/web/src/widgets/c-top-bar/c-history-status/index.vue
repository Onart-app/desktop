<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { shortcutKeys, useActStore } from '../../../shared/lib/index.ts';
import CBarListStatus from '../c-bar-list-status/index.vue';
import CHistoryPopover from '../c-history-popover/index.vue';
import { historyOpenKey } from '../history-keys.ts';
import { HISTORY_WORDS } from '../history-labels.ts';

/**
 * `<c-history-status />` — the top bar's action history icon, third in the group with the queue and the downloads: the `history` icon alone in a 32 px square (`c-bar-list-status`), the trigger of the history popover (`c-history-popover`). No
 * number: a count of acts says nothing. The icon is dimmed while the history is empty and at rest once it holds acts; the box lights and
 * the icon is drawn filled while the popover is open. The tooltip is «Історія дій» with [H], the key that opens and closes the list
 * (Ctrl+Z is the act, shown on the row it takes). It is drawn on the phone too (the popover is then the bottom sheet) and never gives
 * way when the bar narrows. The parent places it.
 */
const acts = useActStore();
const filled = computed(() => acts.rows.length > 0);

const open = ref(false);

function onKeydown(event: KeyboardEvent): void {
  if (historyOpenKey(event, event.target instanceof Element ? event.target : null)) {
    event.preventDefault();
    open.value = !open.value;
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <c-bar-list-status
    v-model:open="open"
    icon="history"
    :label="HISTORY_WORDS.title"
    :kbd="shortcutKeys('window.history')"
    :filled="filled"
    testid="history"
  >
    <span
      v-if="filled"
      :key="acts.pulse"
      class="c-history-status__ping"
      aria-hidden="true"
      data-testid="history-ping"
    />
    <template #popover="{ anchor }">
      <c-history-popover v-model:open="open" :anchor="anchor" />
    </template>
  </c-bar-list-status>
</template>

<style lang="sass" scoped>
// the ping: a dot at the icon's top right, out of the flow so nothing in the bar moves. A change of the journal remounts it (`:key`), and its
// animation plays once: near-white at once, back to this rest tone (no motion under reduced motion)
.c-history-status__ping
  +top-bar-pill(ping)
  background: icon-ink(3)
  +animate(c-history-ping, ping, null, ping)
  +phone(display, none)
</style>
