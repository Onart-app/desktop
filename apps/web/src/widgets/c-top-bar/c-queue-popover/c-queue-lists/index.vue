<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { PHONE_QUERY, useMediaQuery } from '../../../../shared/lib/index.ts';
import type { Keycaps } from '../../../../shared/lib/index.ts';
import { CButton, CDivider, CEmptyState } from '../../../../shared/ui/index.ts';
import CHistoryRow from '../../c-history-popover/c-history-row/index.vue';
import CQueueRow from '../c-queue-row/index.vue';

import type { IconName } from '../../../../shared/ui/index.ts';
import type { HistoryRowView } from '../../history-labels.ts';
import type { RowView } from '../queue-labels.ts';

/**
 * `<c-queue-lists :now :next :frozen :first-key :empty />` — the lists of a top-bar popover that works like the queue: the empty line, «Зараз» (one row that stays put) and «Далі» (a plain heading, then the rows, which
 * scroll), the rows that failed under a head of their own (with an «Очистити» that takes them all off the list, for the downloads) and, for a list that keeps them, the finished work under it (history rows with a × that only takes the record off the list). It is a fragment: its parts are direct children of the popover's panel (a flex column), so «Далі» and the finished work scroll. The
 * rows are `c-queue-row`s, so the queue and the downloads move, cancel and look the same; the panel owns the keys.
 */
const props = withDefaults(
  defineProps<{
    /** The row that runs, or null. */
    now: RowView | null;
    /** The rows that wait, in order. */
    next: readonly RowView[];
    /** The event stream is lost: the rows are shown in the tertiary tone and cannot be cancelled. */
    frozen: boolean;
    /** The key of the row that gets focus when the popover opens. */
    firstKey: string | null;
    /** Nothing to list and nothing on its way: the empty line is drawn. */
    empty: boolean;
    /** What the empty line says; empty when the caller's head already says it (the icon stays). */
    emptyText?: string | undefined;
    /** The mark over the empty line's words. */
    emptyIcon?: IconName;
    /** The empty line's next step: a verb, with its keycaps in `emptyKbd` (the phone, which has no keys, shows neither). */
    emptyHint?: string | undefined;
    emptyKbd?: Keycaps | undefined;
    /** The lists follow the top block directly: no hairline between, a step of room instead. */
    afterHead?: boolean;
    /** The other side's work as one opaque row after «Далі», or none. */
    other?: RowView | null;
    /** The rows that failed (a download with its retry), under a head of their own after «Далі». */
    failed?: readonly RowView[];
    /** The head of the failed rows. */
    failedHead?: string;
    /** The button in that head that takes every failed row off the list; none: the head has no button. */
    failedClear?: string;
    /** The leftover `.part` files of stopped downloads (a download's resume and delete), under a head of their own after the failed rows. */
    leftovers?: readonly RowView[];
    /** The head of the leftover rows. */
    leftoversHead?: string;
    /** The finished work, drawn like the action history's rows under «Далі», newest first; none for a list that keeps no records. */
    finished?: readonly HistoryRowView[];
    /** The head of the finished work. */
    finishedHead?: string;
    /** The button in that head that takes every record off the list. */
    finishedClear?: string;
    /** Changes when a change of a request's frames was refused: its stepper stands on the true total again. */
    resync?: number;
  }>(),
  {
    resync: 0,
    afterHead: false,
    emptyIcon: 'queue',
    emptyHint: undefined,
    emptyKbd: undefined,
    other: null,
    failed: () => [],
    failedHead: '',
    failedClear: '',
    leftovers: () => [],
    leftoversHead: '',
    finished: () => [],
    finishedHead: '',
    finishedClear: '',
  },
);

const emptyShown = computed(() => props.emptyText ?? w().web.widgets.cTopBar.queue.empty);

const phone = useMediaQuery(PHONE_QUERY);

// «Зараз» (it stays put), «Далі» (a model's files after it) and the failed rows: one way to draw a list of rows, the empty ones left out
const lists = computed(() =>
  [
    {
      key: 'now',
      head: w().web.widgets.cTopBar.queue.now,
      rows: props.now ? [props.now, ...props.now.children] : [],
    },
    {
      key: 'next',
      head: w().web.pages.pSettings.firstRun.next,
      rows: props.next.flatMap((group) => [group, ...group.children]),
    },
    { key: 'other', head: '', rows: props.other ? [props.other] : [] },
    {
      key: 'failed',
      head: props.failedHead,
      rows: props.failed.flatMap((group) => [group, ...group.children]),
    },
    { key: 'leftovers', head: props.leftoversHead, rows: props.leftovers },
  ].filter((list) => list.rows.length > 0),
);

// the phone's rows keep a column for the × only while some row of the sheet draws one (a remote phone's downloads draw none)
const drawsCancel = computed(
  () =>
    props.frozen ||
    lists.value.some((list) =>
      list.rows.some(
        (row) => row.cancellable || row.retry !== undefined || row.remove !== undefined,
      ),
    ),
);
// the block above the lists parts them from it: the first list's (or the finished work's, with no list) rule is left out
const ruled = computed(() => props.afterHead);

defineEmits<{
  /** A row's × was pressed. */
  cancel: [view: RowView];
  /** A row's frames stepper changed the request's total. */
  count: [view: RowView, total: number];
  /** A running row's skip button was pressed. */
  skip: [view: RowView];
  /** The second button of a row (a failure's «Прибрати», a leftover's delete) was pressed. */
  'remove-row': [view: RowView];
  /** The retry button of a failed download was pressed. */
  retry: [view: RowView];
  /** The «Очистити» of the failed rows was pressed: every failure leaves the list, nothing else. */
  'clear-failed': [];
  /** The × of a finished record was pressed: the record leaves the list, nothing else. */
  remove: [key: string];
  /** The «Очистити» of the finished work was pressed: every record leaves the list, nothing else. */
  'clear-finished': [];
  /** The left box of a finished record was pressed: its frame is to be shown in its project. */
  'show-finished': [key: string];
  /** A group row (a model's files) was pressed: it unfolds or folds, by its key. */
  toggle: [key: string];
  /** A row's «чекає модель» link was pressed. */
  memory: [];
}>();
</script>

<template>
  <c-empty-state
    v-if="empty"
    :icon="emptyIcon"
    :text="emptyShown"
    :hint="phone ? undefined : emptyHint"
    :kbd="phone ? undefined : emptyKbd"
    data-testid="queue-empty"
  />
  <template v-for="(list, at) in lists" :key="list.key">
    <c-divider v-if="!(ruled && at === 0)" class="c-queue-lists__rule" />
    <div
      v-if="list.key === 'failed' && failedClear !== ''"
      class="c-queue-lists__finished-head"
      :class="{ 'c-queue-lists__first': ruled && at === 0 }"
    >
      <h3 class="c-queue-lists__finished-title" data-testid="queue-failed-head">
        {{ list.head }}
      </h3>
      <c-button
        class="c-queue-lists__clear"
        compact
        quiet
        data-testid="queue-failed-clear"
        @click="$emit('clear-failed')"
      >
        {{ failedClear }}
      </c-button>
    </div>
    <h3
      v-else-if="list.head !== ''"
      class="c-queue-lists__section"
      :class="{ 'c-queue-lists__first': ruled && at === 0 }"
      :data-testid="`queue-${list.key}-head`"
    >
      {{ list.head }}
    </h3>
    <ul
      :class="list.key === 'now' ? 'c-queue-lists__fixed' : 'c-queue-lists__list_scroll'"
      role="list"
      :aria-label="list.head"
      :data-testid="`queue-${list.key}`"
    >
      <c-queue-row
        v-for="view in list.rows"
        :key="view.key"
        :view="view"
        :frozen="frozen"
        :first="view.key === firstKey"
        :column="drawsCancel"
        :resync="resync"
        @cancel="$emit('cancel', $event)"
        @count="(row, total) => $emit('count', row, total)"
        @skip="$emit('skip', $event)"
        @retry="$emit('retry', $event)"
        @remove="$emit('remove-row', $event)"
        @memory="$emit('memory')"
        @toggle="$emit('toggle', $event)"
      />
    </ul>
  </template>
  <template v-if="finished.length > 0">
    <c-divider v-if="!(ruled && lists.length === 0)" class="c-queue-lists__rule" />
    <div
      class="c-queue-lists__finished-head"
      :class="{ 'c-queue-lists__first': ruled && lists.length === 0 }"
    >
      <h3 class="c-queue-lists__finished-title" data-testid="queue-finished-head">
        {{ finishedHead }}
      </h3>
      <c-button
        v-if="finishedClear !== ''"
        class="c-queue-lists__clear"
        compact
        quiet
        data-testid="queue-finished-clear"
        @click="$emit('clear-finished')"
      >
        {{ finishedClear }}
      </c-button>
    </div>
    <ul
      class="c-queue-lists__finished"
      role="list"
      :aria-label="finishedHead"
      data-testid="queue-finished"
    >
      <c-history-row
        v-for="view in finished"
        :key="view.key"
        :view="view"
        @pick="$emit('show-finished', view.key)"
        @flip="$emit('remove', view.key)"
      />
    </ul>
  </template>
</template>

<style lang="sass" scoped>
// across the popover, to its edges
.c-queue-lists__rule
  +top-bar-popover(rule)

// «Зараз» and «Далі» heads: the same quiet label as the projects', on the top block's left edge
.c-queue-lists__section
  display: flex
  flex: none
  align-items: center
  +list-head
  +queue-popover(edge)
  +gutter-room-margin

// the finished work's head: the label as the other heads, «Очистити» at the right edge where the notifications' head has it
.c-queue-lists__finished-head
  +top-bar-popover(head)
  +queue-popover(edge)

.c-queue-lists__finished-title
  flex: 1
  min-width: 0
  +list-head(0)

.c-queue-lists__clear
  +top-bar-popover(clear)

// the first list stands a step under the top block, which no hairline parts it from
.c-queue-lists__first
  +queue-popover(first)

// the running row does not scroll: it gives the stable scrollbar gutter's width to the list below, so the × column never moves
.c-queue-lists__fixed
  +gutter-room

.c-queue-lists__list_scroll
  flex: 1 1 auto
  min-height: 0
  overflow-y: auto
  overscroll-behavior: contain
  +stable-gutter

// the finished work scrolls on its own, below «Далі», and never takes more than the history's list does
.c-queue-lists__finished
  flex: 0 1 auto
  min-height: 0
  max-height: vh(history-max)
  overflow-y: auto
  overscroll-behavior: contain
  +stable-gutter

// the history's rows keep this popover's edges: the thumbnail on the left edge, a gap before the words, the right box on the right edge
// (the phone's rows already stand on the sheet's gutter, which is this popover's inset there)
.c-queue-lists__finished :deep(.c-history-row)
  +queue-popover(history-row)

.c-queue-lists__finished :deep(.c-history-row__main)
  +queue-popover(history-main)

.c-queue-lists__finished :deep(.c-history-row__slot)
  +queue-popover(history-slot)
</style>
