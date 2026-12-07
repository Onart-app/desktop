<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue';

import { deadRowText, matchesNow, TOUCH_QUERY, useActStore } from '../../../shared/lib/index.ts';
import {
  ACT_SLOT,
  CButton,
  CPopover,
  CTooltip,
  goToAct,
  showToast,
} from '../../../shared/ui/index.ts';
import CBarPopoverBody from '../c-bar-popover-body/index.vue';
import CBarRowList from '../c-bar-row-list/index.vue';
import { historyRowKey } from '../history-keys.ts';
import { HISTORY_WORDS, historyView } from '../history-labels.ts';
import { listKeydown, POPOVER_WIDTH } from '../queue-keys.ts';

import type { HistoryRowView } from '../history-labels.ts';

/** How often an open list re-reads the clock, so a row whose hold ended goes dead while the user looks at it. */
const TICK_MS = 1000;

/**
 * `<c-history-popover v-model:open :anchor />` — the action history off the top bar's history icon, built like the
 * downloads' popover (`c-popover`, ↑ ↓ Home End as `queue-keys.ts`): the head «Історія дій», a hairline, then the journal as `c-history-row`s,
 * newest first; the focus opens on the boundary row (the newest act in effect), with none in effect on the oldest grey row. A row's button
 * takes the whole journal to that row's state (`goToAct`): ↶ rolls back to and including the row, ↷ brings back to it, one row after another;
 * Enter does the same on the focused row, and Ctrl+Z / Ctrl+Y move the boundary one row as everywhere. With no acts: the empty state, the
 * icon over «Дій ще не було» and nothing else (`c-empty-state`). The head's one trailing slot holds one button: «Застосувати» while a grey row
 * exists, which drops the grey rows at once, as the next act would (`apply`; no key); else «Очистити», which drops every row (`clear`). On the phone `c-popover` is the bottom sheet with the same
 * head. The icon owns `open` and the anchor; the rows are the store's (`useActStore`).
 */
defineProps<{
  /** What the popover hangs from: the history icon. */
  anchor: HTMLElement | null;
}>();
const open = defineModel<boolean>('open', { default: false });

const acts = useActStore();
// the clock of an open list; it stops with the list
const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | undefined;
watch(
  open,
  (shown) => {
    clearInterval(clock);
    now.value = Date.now();
    clock = shown
      ? setInterval(() => {
          now.value = Date.now();
        }, TICK_MS)
      : undefined;
  },
  { immediate: true },
);
onScopeDispose(() => {
  clearInterval(clock);
});

const view = computed(() => historyView(acts.rows, now.value));
const initialKey = computed(() => view.value.initial);
const body = ref<InstanceType<typeof CBarPopoverBody> | null>(null);
const root = computed(() => body.value?.root ?? null);
const popover = ref<{ dismiss: () => void } | null>(null);
const headButton = ref<InstanceType<typeof CButton> | null>(null);
const headEl = computed(() => {
  const el: unknown = headButton.value?.$el;
  return el instanceof HTMLElement ? el : null;
});
/** The head's one button: which it is by the rows. */
const headAct = computed(() =>
  view.value.grey
    ? { word: HISTORY_WORDS.apply, tip: HISTORY_WORDS.applyTip, testId: 'history-apply' }
    : { word: HISTORY_WORDS.clear, tip: '', testId: 'history-clear' },
);

/**
 * «Застосувати» drops the grey rows, «Очистити» every row. «Очистити» takes «Застосувати»'s place at once, so the second click of a double click
 * is ignored. The focus goes back to the list.
 */
async function pressHead(event: MouseEvent): Promise<void> {
  if (event.detail > 1) {
    return;
  }
  if (view.value.grey) {
    acts.apply();
  } else {
    acts.clear();
  }
  await nextTick();
  root.value?.focus();
}

function rowElements(): HTMLElement[] {
  return [...(root.value?.querySelectorAll<HTMLElement>('[data-history-row]') ?? [])];
}

/**
 * Presses the right box of a row: its button walks the journal to the row's state (`goToAct`); a dead row has none, its mark says the
 * reason in a toast (a tooltip is not for touch).
 */
function flip(row: HistoryRowView): void {
  if (row.button !== null) {
    void goToAct(row.button.target);
  } else if (row.dead) {
    showToast({ text: deadRowText(row.reason, row.text), slot: ACT_SLOT });
  }
}

/** Presses the left box: the row has the focus already; on a touch screen, which has no tooltip, a toast says what the tooltip would. */
function pick(row: HistoryRowView): void {
  if (row.tipText !== '' && matchesNow(TOUCH_QUERY)) {
    showToast({ text: row.tipText, slot: ACT_SLOT });
  }
}

/** Moves the focus between the rows, or flips the focused one (the focus stays on the row). */
function onKeydown(event: KeyboardEvent): void {
  listKeydown(event, {
    handler: 'history',
    // the panel gives focus back to where it was, as Esc does
    close: () => {
      popover.value?.dismiss();
    },
    rows: rowElements(),
    isRowKey: (press) => historyRowKey(press) === 'flip',
    press: (key) => {
      const row = view.value.rows.find((one) => one.key === key);
      if (row !== undefined) {
        flip(row);
      }
    },
  });
}
</script>

<template>
  <c-popover
    ref="popover"
    v-model:open="open"
    :anchor="anchor"
    :label="HISTORY_WORDS.title"
    :width="POPOVER_WIDTH"
  >
    <c-bar-popover-body
      ref="body"
      :title="HISTORY_WORDS.title"
      data-testid="history-popover"
      @keydown="onKeydown"
    >
      <template v-if="view.rows.length > 0" #trailing>
        <c-button
          ref="headButton"
          class="c-history-popover__act"
          compact
          quiet
          :data-testid="headAct.testId"
          @click="pressHead"
        >
          {{ headAct.word }}
        </c-button>
        <c-tooltip :target="headEl" :text="headAct.tip" />
      </template>
      <c-bar-row-list
        class="c-history-popover__list"
        :rows="view.rows"
        :initial="initialKey"
        icon="history"
        :text="HISTORY_WORDS.empty"
        test-stem="history"
        @flip="flip"
        @pick="pick"
      />
    </c-bar-popover-body>
  </c-popover>
</template>

<style lang="sass" scoped>
// the head's button stands at its right edge (as the notifications' «Очистити»)
.c-history-popover__act
  +top-bar-popover(clear)

.c-history-popover__list
  flex: 1 1 auto
  min-height: 0
</style>
