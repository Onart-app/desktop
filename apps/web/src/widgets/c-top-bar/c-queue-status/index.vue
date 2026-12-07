<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { isEscape } from '../../../shared/lib/index.ts';
import { useQuery } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { useQueueActions } from '../../../features/queue-actions/index.ts';
import { useCloseOnSettings } from '../../../features/settings-nav/index.ts';
import { useBackendLost, useStudioApi } from '../../../shared/api/index.ts';
import { shortcutKeys, useFinishedStore } from '../../../shared/lib/index.ts';
import { CIcon, CTooltip } from '../../../shared/ui/index.ts';
import CQueuePopover from '../c-queue-popover/index.vue';
import { queueDot } from '../bar-dot.ts';
import CBarDot from '../c-bar-dot/index.vue';
import { llmNote, queueHeadWord, queueIcon, queuePill } from '../labels.ts';
import { queueKey } from '../queue-keys.ts';
import { useSettledDot } from '../use-bar-dot.ts';

/**
 * `<c-queue-status />` — the top bar's queue pill (icon and number only): ONE
 * rounded 32 px box as wide as its content that holds the queue and nothing about memory. Inside it the trigger button — the queue's
 * icon (by state) and, while frames are queued, their count (the one running and those waiting), the text on the left and as wide as its digits: no width is reserved
 * (none is reserved), so the box is as wide as its content, and the icon alone is the 32 px square. Empty: the icon dimmed and no number; frames queued (or a call to the local LLM): the icon at rest tone; the icon is the queue's state: `queue-idle` at rest, `queue-running` while frames run or wait, `queue-paused` while paused, each filled while the popover is open. A dot at the icon's top right says what the list is doing (`c-bar-dot`: lit while work moves, blinking while it stands for more than a moment, red when only a failure is left, grey for finished records alone).
 * No word, no pause and no quick action: a click opens the queue window ([Q] too, [Alt]+[Q] from a text field), where the user takes one
 * frame off or all of them, and pauses ([Shift]+[Q] pauses and resumes without opening it). The tooltip carries what the pill no longer
 * says: the queue's state in words (with its numbers; the window's body says it without), the local LLM's note, «Обслуговування» and a lost event stream. A lost stream
 * swaps the icon for the offline glyph and the whole bar dims (a lost stream with no trigger is the alert icon beside plain text); maintenance (agents are being refused, which must not hide behind a quiet queue) lights a hollow dot at
 * the icon's corner. `system.status` follows the events (the cache is patched by them) and is read again when the stream resumes. While the
 * studio does not answer the line is only «Немає звʼязку з бекендом» and nothing opens. The parent places it.
 */
const { orpc } = useStudioApi();
// the status follows the events and refetches when the stream resumes; nothing polls it
const status = useQuery(orpc.system.status.queryOptions());
const actions = useQueueActions();

const queueOpen = ref(false);
const trigger = ref<HTMLElement | null>(null);
// the popover hangs from the whole pill, so its right edge is the pill's
const pillBox = ref<HTMLElement | null>(null);

// «connecting» is the normal start of every page load; only a drop is worth a word
const streamLost = useBackendLost();
const maintenance = computed(() => Boolean(status.data.value?.maintenance));
const view = computed(() => {
  const queue = status.data.value?.queue;
  return queue === undefined ? { count: null, lit: false } : queuePill(queue);
});
// the dot and the icon say what the queue is doing without a word: the queue's state and the finished jobs it still lists
const finished = useFinishedStore();
const dotNow = computed(() =>
  queueDot({
    queue: status.data.value?.queue,
    finished: {
      count: finished.rows.length,
      failed: finished.rows.filter((row) => row.job.state === 'failed').length,
    },
  }),
);
const dot = useSettledDot(dotNow);
/** The queue's icon: the studio-does-not-answer glyph while the stream is lost (the bar dims with it), the glyph of the queue's state otherwise (idle while the status has not come). */
const icon = computed(() => {
  const queue = status.data.value?.queue;
  if (streamLost.value) {
    return 'offline';
  }
  return queueIcon(queue, queueOpen.value);
});
/** The tooltip: «Черга», the queue's state, the local LLM's note, the lost stream and maintenance, one per line. */
const tip = computed(() => {
  const queue = status.data.value?.queue;
  const lines = [w().web.widgets.cTopBar.queue.title];
  if (queue !== undefined) {
    lines.push(queueHeadWord(queue));
    const llm = llmNote(queue);
    if (llm !== null && queue.running === null && queue.queued === 0) {
      lines.push(`✦ ${llm}`);
    }
  }
  if (streamLost.value) {
    lines.push(w().common.backendLost);
  }
  if (maintenance.value) {
    lines.push(w().web.widgets.cTopBar.queue.maintenance);
  }
  return lines.filter((line) => line !== '').join('\n');
});
// the pill's look (its box, its hover) is drawn only while the line has a trigger: the lone «Бекенд не відповідає» word is plain text
const pill = computed(() => !status.isError.value && status.data.value !== undefined);

// the settings window is the one layer over the page: opening it (a key does, with the popover open) closes the popover, so
// Esc never has two layers to choose between and the window cannot end up under a popover
useCloseOnSettings(() => {
  queueOpen.value = false;
});

// nothing opens while the studio does not answer
watch(
  () => status.isError.value,
  (failed) => {
    if (failed) {
      queueOpen.value = false;
    }
  },
);

/** Esc while focus is in the pill closes the popover; true when it did. */
function closeOnEscape(event: KeyboardEvent, target: Element | null): boolean {
  if (!isEscape(event) || !queueOpen.value || target?.closest('.c-queue-status') == null) {
    return false;
  }
  event.preventDefault();
  queueOpen.value = false;
  trigger.value?.focus({ preventScroll: true });
  return true;
}

/** Runs the page-wide key `queueKey` named: [Shift]+[Q] pauses, [Alt]+[Q] only opens (it works from a text field), [Q] toggles. */
function runKey(key: 'pause' | 'open' | 'toggle'): void {
  if (key === 'pause') {
    void actions.togglePause();
  } else {
    queueOpen.value = key === 'open' ? true : !queueOpen.value;
  }
}

function onKeydown(event: KeyboardEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  if (closeOnEscape(event, target)) {
    return;
  }
  const key =
    status.data.value === undefined || status.isError.value ? null : queueKey(event, target);
  if (key !== null) {
    event.preventDefault();
    runKey(key);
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
  <div
    ref="pillBox"
    class="c-queue-status"
    :class="{ 'c-queue-status_pill': pill }"
    data-testid="status"
  >
    <span v-if="status.isError.value" class="c-queue-status__word" data-testid="status-error">
      <c-icon class="c-queue-status__alert" name="alert" />
      <span class="c-queue-status__text">{{ w().common.backendLost }}</span>
    </span>
    <template v-else-if="status.data.value">
      <button
        ref="trigger"
        class="c-queue-status__trigger"
        :class="{
          'c-queue-status__trigger_lit': view.lit,
          'c-queue-status__trigger_counted': view.count !== null,
        }"
        type="button"
        :aria-label="w().web.widgets.cTopBar.queue.title"
        aria-haspopup="dialog"
        :aria-expanded="queueOpen"
        data-testid="queue-trigger"
        @click="queueOpen = !queueOpen"
      >
        <c-icon class="c-queue-status__icon" :name="icon" />
        <c-bar-dot :dot="dot" />
        <span v-if="view.count !== null" class="c-queue-status__count" data-testid="queue-count">{{
          view.count
        }}</span>
        <span
          v-if="maintenance"
          class="c-queue-status__dot"
          role="img"
          :aria-label="w().web.widgets.cTopBar.queue.maintenance"
          data-testid="maintenance"
        />
        <c-tooltip :target="trigger" :text="tip" :kbd="shortcutKeys('queue.toggle')" />
      </button>
    </template>
    <span v-else-if="streamLost" class="c-queue-status__word" data-testid="stream">
      <c-icon class="c-queue-status__alert" name="alert" />
      <span class="c-queue-status__text">{{ w().common.backendLost }}</span>
    </span>
    <c-queue-popover v-if="status.data.value" v-model:open="queueOpen" :anchor="pillBox" />
  </div>
</template>

<style lang="sass" scoped>
.c-queue-status
  display: flex
  align-items: center
  min-width: 0
  font-variant-numeric: tabular-nums

// the pill: one box as wide as its content; hover tints the whole box, and it stays lit while the popover is open
.c-queue-status_pill
  +top-bar-pill

// a lost connection: the alert icon in the danger tone beside the plain word
.c-queue-status__word
  display: flex
  align-items: center
  gap: space(2)
  min-width: 0
  +text(label)

.c-queue-status__text
  min-width: 0
  +truncate

.c-queue-status__alert
  +alert-icon

// the status line is the popover's trigger; the pill lights, not the button. The icon is dimmed while the queue is empty, at rest once
// frames wait (or the local LLM has a call in it); a lost event stream paints it red
.c-queue-status__trigger
  position: relative
  flex: 0 1 auto
  overflow: hidden
  +top-bar-pill(trigger)
  // the icon alone: a 32 px square like the bar's other icon controls
  justify-content: center
  min-width: size(control-sm)
  padding: 0

// with a number beside the icon: 8 px at the sides
.c-queue-status__trigger_counted
  padding: 0 space(2)

.c-queue-status__icon
  flex: none
  +tone(3, icon)

.c-queue-status__trigger_lit .c-queue-status__icon
  +tone(2, icon)

// the count: its own digits' width, no slot reserved, drawn only with a number, so the empty queue's mark is as wide as its icon
.c-queue-status__count
  flex: none
  +text(label, 1)
  white-space: nowrap

// maintenance: the memory pill's hollow dot (icon-ink(2), no hue) at the icon's lower corner; the upper one is the activity dot's
.c-queue-status__dot
  +top-bar-pill(dot)
  bottom: space(1)
  right: space(1)
</style>
