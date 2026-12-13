<script setup lang="ts">
import { computed } from 'vue';

import {
  useQueuedFrames,
  useUpdateAct,
  useUpdateNotice,
  useUpdateStatus,
} from '../../entities/update/index.ts';
import { isLoopbackHost } from '../../shared/lib/index.ts';
import CUpdateBook from './c-update-book.vue';

/**
 * `<c-update-modal />` — the update window (`c-update-book`, an open book): the notice of a newer release, once per version on this client
 * (`useUpdateNotice`), the act it starts and the window after the update. «Оновити» starts the update the settings row starts and the window
 * stays open through every step of the act and after a failure; the top bar's button opens it again. Every way of closing it remembers the
 * version. On the PC only the acts («Оновити», «Скасувати», «Спробувати знову») are drawn; another device sees the facts and the progress.
 * The app root draws it while `open` holds.
 */
const { release, open, begin, dismiss } = useUpdateNotice();
const status = useUpdateStatus();
const act = useUpdateAct();
const queued = useQueuedFrames();
// another device sees the news and the progress and no act: updating stops the studio and runs an installer on the PC
const onPc = isLoopbackHost(window.location.hostname);
const shown = computed(() => (open.value ? status.data.value : undefined));

/** «Оновити» and «Спробувати знову»: the window is held open, the act starts (the row and the bar follow it); a refusal leaves it to the status. */
async function install(): Promise<void> {
  begin();
  try {
    await act.apply();
  } catch {
    // the studio refused or did not answer: the window keeps the state the status events tell
  }
}

/** «Скасувати»: the act ends before the studio is stopped; a refusal leaves the state the status events tell. */
async function cancel(): Promise<void> {
  try {
    await act.cancel();
  } catch {
    // the act had already moved on or the studio did not answer: the window keeps the state the status events tell
  }
}
</script>

<template>
  <c-update-book
    v-if="shown !== undefined && release !== null"
    :status="shown"
    :release="release"
    :on-pc="onPc"
    :queued="queued"
    @install="() => void install()"
    @cancel="() => void cancel()"
    @close="dismiss"
  />
</template>
