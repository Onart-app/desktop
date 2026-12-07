<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import { otherSide, progressFraction } from '@onart/contracts';

import { useMemoryReadingStore, useMemoryWindowStore } from '../../../entities/memory/index.ts';
import { useProjectScope } from '../../../entities/project/index.ts';
import { useOpenInProject } from '../../../features/frame-actions/index.ts';
import { useQueueActions } from '../../../features/queue-actions/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import {
  PHONE_QUERY,
  shortcutPressed,
  shownSide,
  useFinishedStore,
  useMediaQuery,
} from '../../../shared/lib/index.ts';
import { CDivider, CPopover, CProgress } from '../../../shared/ui/index.ts';
import { queueEmptyWord } from '../labels.ts';
import { popoverKey, POPOVER_WIDTH, walkRows } from '../queue-keys.ts';
import { usePopoverList } from '../use-popover-list.ts';
import CQueueHead from './c-queue-head/index.vue';
import CQueueLists from './c-queue-lists/index.vue';
import { FINISHED_WORDS, finishedView } from './finished-labels.ts';
import { describeRow, describeSideRow, spellSummary } from './queue-labels.ts';
import { useQueueData } from './use-queue-data.ts';
import { useTicker } from './use-ticker.ts';

import type { PopoverKey } from '../queue-keys.ts';
import type { RowContext, RowView } from './queue-labels.ts';

/**
 * `<c-queue-popover v-model:open :anchor />` — the queue off the top bar's queue pill
 * The head names the queue (nothing about memory: the GPU, the model in memory and the
 * engine are the memory pill's dropdown), and holds ⏸ / ▶ ([Shift]+[Q]) and, while anything waits, «Очистити
 * чергу» ([Shift]+[Del]: `queue.clear`, undone from its toast). The head and «Зараз» (the job that runs, with its
 * progress bar) stay put; only «Далі» scrolls (its head says the state once: «Далі | 147 кадрів», the count after a vertical divider; a pause is said once, by the state line under the head, 3.118b).
 * Every job names its turn by its own `prompt`, and a request stands on one row only. «Зараз» is the request in work: the prompt, the terminal when the
 * CLI sent it (the user is never written) and the project's name when it is not the open one, with its skip and × on that line; then where its running
 * frame stands and its model, ended by its frames stepper; then the bar. A «Далі» row is one 32 px line (prompt, «− n1/n2 +», ×). The stepper changes how many
 * frames a request makes (a higher total adds the frames in one `generate.more`, a lower one cancels the last waiting frames in one call). A row's × takes off
 * its whole request by its turn («Зняти запит»); Del does the same on the focused row, ↑ ↓ Home End move,
 * [Q] and Esc close it and give focus back to where it was, Tab walks inside. A call to the local LLM (✦) is a row too, ✦ hanging in the left padding:
 * it runs in «Зараз» with its seconds and a traveling bar, or waits first in «Далі»; its × takes it off through
 * `llm.cancel`, and it has none while it only cools down. When the event stream is lost the rows freeze in the
 * tertiary tone and cannot be cancelled. Under «Далі» stand the finished jobs this window saw end («Готово»), drawn like the history's rows, each with a × that takes the record off the list and never the frame (Del does the same on the focused one); a press on a record shows its frame in its project. The other side's work (the anonymous session's, or the normal workspaces') stands after «Далі» as one row: its side's name, how many items it holds and its progress, with no press, no menu and no ×. On the phone the popover is a sheet whose head also holds the pause button and a
 * «Очистити чергу» line (44 px targets; the bar has no room for the pause). It is drawn by `c-popover`; the top bar owns
 * `open` and the anchor, and does not open it while the studio does not answer.
 */
defineProps<{
  /** What the popover hangs from: the whole pill, so its right edge lines up with the pill's, not the trigger's. */
  anchor: HTMLElement | null;
}>();
const open = defineModel<boolean>('open', { default: false });

const { orpc } = useStudioApi();
const scope = useProjectScope();
const phone = useMediaQuery(PHONE_QUERY);
const status = useQuery(orpc.system.status.queryOptions());
const actions = useQueueActions();
const openInProject = useOpenInProject();
const data = useQueueData(open);

const memoryReading = useMemoryReadingStore();
const { frozen, root, popover, rowElements } = usePopoverList(
  '[data-queue-row], [data-history-row]',
);

// the seconds of a running LLM call and the spell's estimate: a 1 s ticker, only while the popover is open and one is shown
const llmRuns = computed(
  () => data.rows.value.now?.kind === 'llm' && data.rows.value.now.task.state === 'running',
);
const spellRuns = computed(() => (status.data.value?.queue.spell ?? null) !== null);
const nowMs = useTicker(computed(() => open.value && (llmRuns.value || spellRuns.value)));

const context = computed<RowContext>(() => ({
  paused: status.data.value?.queue.paused === true,
  engineState: status.data.value?.engine.state,
  openProjectId: scope.projectId.value,
  projectName: data.projectName,
  modelName: data.modelName,
  nowMs: nowMs.value,
  frozen: frozen.value,
  memory: memoryReading.reading,
  turn: (turnId) => (status.data.value?.queue.turns ?? []).find((turn) => turn.turnId === turnId),
}));
// the spell's «Усього» line: the running frame's step counts toward the bar
const summary = computed(() => {
  const spell = status.data.value?.queue.spell;
  if (spell === null || spell === undefined) {
    return null;
  }
  const row = data.rows.value.now;
  const running = row?.kind === 'job' ? (progressFraction(row.job) ?? 0) : 0;
  return spellSummary(spell, nowMs.value, running, status.data.value?.queue.turns.length ?? 0);
});
const now = computed(() => {
  const row = data.rows.value.now;
  return row === null ? null : describeRow(row, context.value);
});
const next = computed(() => data.rows.value.next.map((row) => describeRow(row, context.value)));
// the other side's work: one row, never what it is
const other = computed(() => {
  const work = status.data.value?.queue.other ?? null;
  return work === null ? null : describeSideRow(work, otherSide(shownSide.value));
});
const empty = computed(
  () =>
    now.value === null && next.value.length === 0 && other.value === null && !data.loading.value,
);
// anything that has not started: «Очистити чергу» is offered then
const waiting = computed(() => next.value.some((view) => view.kind === 'job'));
// the spell's line carries the numbers; the state itself (paused, working, waiting) is said by the head's button, the pill and the rows
const facts = computed(() => summary.value?.parts ?? []);
// the finished jobs this window saw end, drawn like the history's rows; the store is the page's, so they outlast the popover
const finished = useFinishedStore();
const finishedRows = computed(() => finishedView(finished.rows, context.value));
const firstKey = computed(() => now.value?.key ?? next.value[0]?.key ?? null);

const memoryWindow = useMemoryWindowStore();

/** The «чекає модель» link of a row: this popover closes and the memory window opens (one layer at a time). */
function showMemory(): void {
  open.value = false;
  memoryWindow.show();
}

function cancelRow(view: RowView): void {
  if (frozen.value || !view.cancellable) {
    return;
  }
  if (view.llmTaskId !== undefined) {
    void actions.cancelLlm(view.llmTaskId);
  } else if (view.turnId === null) {
    void actions.cancelJobs(view.jobIds);
  } else {
    // a job row is its whole request: the running frame and the waiting ones go in one call by the turn
    void actions.cancelTurn(view.turnId);
  }
}

// the totals asked and not yet answered, by turn: the same total asked twice (Enter, then blur) is one call
const asked = new Map<string, number>();
// bumped when a change of a request's frames was refused, so its stepper shows the true total again
const resync = ref(0);

/**
 * The stepper of a request's row changed its total: a higher one adds the difference as new frames (`generate.more`), a lower one cancels
 * the last waiting jobs of the row, as many as the difference, in one call. One change, one call.
 */
async function countRow(view: RowView, total: number): Promise<void> {
  const { count, turnId } = view;
  if (frozen.value || count === undefined || turnId === null || asked.get(turnId) === total) {
    return;
  }
  const diff = total - count.total;
  if (diff === 0) {
    return;
  }
  asked.set(turnId, total);
  const done =
    diff > 0
      ? await actions.moreFrames(turnId, diff)
      : await actions.lowerFrames(turnId, view.jobIds.slice(diff));
  if (!done) {
    asked.delete(turnId);
    resync.value += 1;
  }
}
// what the studio says of the turns answers every total asked
watch(
  () => status.data.value?.queue.turns,
  () => {
    asked.clear();
  },
);

/** Finishes the running job's frame from the steps done so far. */
function skipRow(view: RowView): void {
  const [id] = view.jobIds;
  if (!frozen.value && view.skip === true && id !== undefined) {
    void actions.skipJob(id);
  }
}

/** Takes a finished record off the list (the frame it made stays where it is) and keeps the focus inside when it was on that row. */
function removeFinished(key: string): void {
  const rows = rowElements();
  const at = rows.findIndex(
    (row) => row.hasAttribute('data-history-row') && row.dataset.key === key,
  );
  if (at >= 0 && rows[at]?.contains(document.activeElement)) {
    (rows[at + 1] ?? rows[at - 1] ?? root.value)?.focus({ preventScroll: true });
  }
  finished.remove(key);
}

/** A press on a finished record shows the frame it made in its project and closes the popover; a record with no frame (a failed job) does nothing. */
function showFinished(key: string): void {
  const frame = finished.rows.find((record) => record.job.id === key)?.job.frameId;
  if (frame !== undefined) {
    open.value = false;
    void openInProject(frame);
  }
}

/** «Очистити» of the finished work: every record leaves the list (no frame does) and the focus stays in the panel. */
function clearFinished(): void {
  root.value?.focus({ preventScroll: true });
  finished.clear();
}

/** Cancels the focused row (or takes the focused record off the list) and keeps focus inside: on the next row, else the previous, else the panel. */
function cancelFocused(rows: HTMLElement[], current: number): void {
  const focused = rows[current];
  if (focused?.hasAttribute('data-history-row')) {
    removeFinished(focused.dataset.key ?? '');
    return;
  }
  const view = [now.value, ...next.value].find((item) => item?.key === rows[current]?.dataset.key);
  if (view === undefined || view === null || frozen.value || !view.cancellable) {
    return;
  }
  (rows[current + 1] ?? rows[current - 1] ?? root.value)?.focus({ preventScroll: true });
  cancelRow(view);
}

/** «Очистити чергу»: everything that has not started goes off in one call; the focus stays in the panel. */
function clearQueue(): void {
  if (frozen.value || !waiting.value) {
    return;
  }
  root.value?.focus({ preventScroll: true });
  void actions.clearQueue();
}

/** Runs a key of the popover's own (`popoverKey`): [Q] closes it, [Shift]+[Q] pauses or resumes, [Shift]+[Del] clears. */
function runPopoverKey(asked: PopoverKey): void {
  if (asked === 'close') {
    // the panel gives focus back to where it was before the popover opened, as Esc does
    popover.value?.dismiss();
  } else if (asked === 'pause') {
    void actions.togglePause();
  } else {
    clearQueue();
  }
}

/** Moves the focus between the rows, or takes off the focused one; false for a key that is none of these. */
function runRowKey(event: KeyboardEvent): boolean {
  // a row's frames field takes its own arrows: ↑ / ↓ step the count there and never walk the rows
  if (event.target instanceof HTMLInputElement) {
    return false;
  }
  const rows = rowElements();
  const { current, moved } = walkRows(event, rows);
  if (moved) {
    return true;
  }
  if (current >= 0 && shortcutPressed(event, 'queue-row') === 'queue.cancel-row') {
    cancelFocused(rows, current);
    return true;
  }
  return false;
}

function onKeydown(event: KeyboardEvent): void {
  const asked = popoverKey(event);
  if (asked === null) {
    if (!runRowKey(event)) {
      return;
    }
  } else {
    runPopoverKey(asked);
  }
  event.preventDefault();
  event.stopPropagation();
}
</script>

<template>
  <c-popover
    ref="popover"
    v-model:open="open"
    :anchor="anchor"
    :label="w().web.widgets.cTopBar.queue.title"
    :width="POPOVER_WIDTH"
    keep="[data-popover-keep]"
  >
    <div
      ref="root"
      class="c-queue-popover"
      tabindex="-1"
      data-popover-keys
      data-testid="queue-popover"
      @keydown="onKeydown"
    >
      <c-queue-head
        :paused="actions.paused.value"
        :waiting="waiting"
        :frozen="frozen"
        :phone="phone"
        :eta="summary?.eta ?? null"
        @pause="actions.togglePause()"
        @clear="clearQueue"
      />
      <div v-if="facts.length > 0" class="c-queue-popover__spell" data-testid="queue-state">
        <span class="c-queue-popover__spell-text">
          <template v-for="(part, i) in facts" :key="i">
            <c-divider v-if="i > 0" class="c-queue-popover__sep" variant="vertical" />
            <span>{{ part }}</span>
          </template>
        </span>
        <c-progress
          v-if="summary"
          class="c-queue-popover__bar"
          :value="summary.bar"
          :label="w().web.widgets.cTopBar.queue.totalFrames"
        />
      </div>
      <c-queue-lists
        :now="now"
        :next="next"
        :frozen="frozen"
        :first-key="firstKey"
        :after-head="facts.length === 0"
        :empty="empty"
        :empty-text="queueEmptyWord()"
        :other="other"
        :finished="finishedRows"
        :finished-head="FINISHED_WORDS.head"
        :finished-clear="FINISHED_WORDS.clear"
        :resync="resync"
        @cancel="cancelRow"
        @count="countRow"
        @skip="skipRow"
        @remove="removeFinished"
        @clear-finished="clearFinished"
        @show-finished="showFinished"
        @memory="showMemory"
      />
    </div>
  </c-popover>
</template>

<style lang="sass" scoped>
// the head and «Зараз» stay; only the list of «Далі» scrolls inside the panel's own max height
.c-queue-popover
  +top-bar-popover

// the parts of the spell's line, set apart by a hairline
.c-queue-popover__sep
  margin: 0 space(2)

.c-queue-popover__spell
  display: flex
  flex-direction: column
  gap: space(2)
  padding: space(2) 0 0
  +text(label)
  +gutter-room
  // the phone's sheet: the spell's line stands on the gutter, as the head above and the rows below
  +phone
    padding-left: space(4)
    +gutter-room(space(4))

// the parts of the line are set apart by vertical hairlines (ui-look), so the line reads as one row of facts; it starts at the text column
// of the title, «Зараз», «Далі» and the rows
.c-queue-popover__spell-text
  padding-left: $hung-text-start
  +phone
    padding-left: 0
  display: flex
  align-items: center
  flex-wrap: wrap

// the bar under it is as wide as the running row's: from the text column to the row's end
.c-queue-popover__bar
  margin-left: $hung-text-start
  margin-right: space(1)
  +phone
    margin-left: 0
    margin-right: 0
</style>
