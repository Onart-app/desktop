<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

import { otherSide } from '@onart/contracts';

import { shortcutPressed, shownSide, useNotificationStore } from '../../../shared/lib/index.ts';
import { CButton, CPopover } from '../../../shared/ui/index.ts';
import CBarPopoverBody from '../c-bar-popover-body/index.vue';
import CBarRowList from '../c-bar-row-list/index.vue';
import { POPOVER_WIDTH, walkRows } from '../queue-keys.ts';
import { NOTIFICATIONS_WORDS, notificationsView, otherNotesLine } from '../notifications-labels.ts';

import type { HistoryRowView } from '../history-labels.ts';

/**
 * `<c-notifications-popover v-model:open :anchor />` — the notifications off the top bar's bell (what happened without his act and no other
 * list keeps: a background end, a failure): the head «Сповіщення» with «Очистити», a hairline, then every notification as a
 * `c-history-row` (the action history's row), newest first, each with a × that removes it. A press on a row that has an action runs it
 * (opens the section, reloads) and closes the list. A row can only be removed: the list collects messages, and undo stays in the action
 * history. The focus opens on the
 * newest row; ↑ ↓ Home End walk the rows and Enter removes the focused one (the focus goes on to its neighbour). With nothing in the list:
 * the empty state (`c-empty-state`). On the phone `c-popover` is the bottom sheet. The icon owns `open` and the anchor; the rows are the
 * store's (`useNotificationStore`), the shown side's: the other side's are one line under them, its name and a count.
 */
defineProps<{
  /** What the popover hangs from: the bell. */
  anchor: HTMLElement | null;
}>();
const open = defineModel<boolean>('open', { default: false });

const store = useNotificationStore();
const view = computed(() => notificationsView(store.rows));
// the other side's notifications as one line with a count
const other = computed(() => otherNotesLine(store.otherCount, otherSide(shownSide.value)));
const initialKey = computed(() => view.value.rows[0]?.key ?? null);
const body = ref<InstanceType<typeof CBarPopoverBody> | null>(null);
const root = computed(() => body.value?.root ?? null);

function rowElements(): HTMLElement[] {
  return [...(root.value?.querySelectorAll<HTMLElement>('[data-history-row]') ?? [])];
}

/** Removes a row; the focus goes to the row that takes its place (the next older one, else the one before), else to the list itself. */
async function remove(key: string, at = -1): Promise<void> {
  store.remove(key);
  await nextTick();
  const rows = rowElements();
  (rows[Math.min(at, rows.length - 1)] ?? root.value)?.focus();
}

/** A press on a row's words runs its action, if it has one, and closes the list. */
function pickRow(row: HistoryRowView): void {
  const action = store.rows.find((one) => one.id === row.key)?.action;
  if (action !== undefined) {
    open.value = false;
    action();
  }
}

/** Removes the row its box was pressed on; the focus goes on from that row's place. */
function removeRow(row: HistoryRowView): Promise<void> {
  return remove(
    row.key,
    view.value.rows.findIndex((one) => one.key === row.key),
  );
}

/** Moves the focus between the rows, or removes the focused one with Enter. */
function onKeydown(event: KeyboardEvent): void {
  const rows = rowElements();
  const { current, moved } = walkRows(event, rows);
  if (!moved) {
    const key = rows[current]?.dataset.key;
    if (event.repeat || shortcutPressed(event, 'act-row') === null || key === undefined) {
      return;
    }
    void remove(key, current);
  }
  event.preventDefault();
  event.stopPropagation();
}
</script>

<template>
  <c-popover
    v-model:open="open"
    :anchor="anchor"
    :label="NOTIFICATIONS_WORDS.title"
    :width="POPOVER_WIDTH"
  >
    <c-bar-popover-body
      ref="body"
      :title="NOTIFICATIONS_WORDS.title"
      data-testid="notifications-popover"
      @keydown="onKeydown"
    >
      <template v-if="!view.empty" #trailing>
        <c-button
          class="c-notifications-popover__clear"
          compact
          quiet
          data-testid="notifications-clear"
          @click="store.clear()"
        >
          {{ NOTIFICATIONS_WORDS.clear }}
        </c-button>
      </template>
      <c-bar-row-list
        class="c-notifications-popover__list"
        :rows="view.rows"
        :initial="initialKey"
        icon="notifications"
        :text="NOTIFICATIONS_WORDS.empty"
        test-stem="notifications"
        @flip="removeRow"
        @pick="pickRow"
      />
      <p
        v-if="other !== null"
        class="c-notifications-popover__other"
        data-testid="notifications-other"
      >
        {{ other }}
      </p>
    </c-bar-popover-body>
  </c-popover>
</template>

<style lang="sass" scoped>
// «Очистити» stands at the head's right edge
.c-notifications-popover__clear
  +top-bar-popover(clear)

.c-notifications-popover__list
  flex: 1 1 auto
  min-height: 0

// the other side's line: a quiet count under the rows, on the rows' text column
.c-notifications-popover__other
  flex: none
  margin: 0
  padding: space(2) 0
  padding-left: $hung-text-start
  +text(label)
  color: text-ink(3)
  +phone
    padding-left: space(4)
</style>
