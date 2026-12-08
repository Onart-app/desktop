<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { useQuery } from '@tanstack/vue-query';
import { computed, nextTick, ref, watch } from 'vue';

import {
  cancelsOf,
  deleteQuestion,
  ENDED_WORDS,
  isActEnded,
  modelNames,
  ownerKey,
  useDownloadRetry,
  useDownloadStop,
  useEndedActions,
  useEndedDownloads,
} from '../../../entities/downloads/index.ts';
import { useModelsDoor, useRemoteRights } from '../../../entities/settings/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import {
  PHONE_QUERY,
  shortcutKeys,
  shortcutPressed,
  useMediaQuery,
} from '../../../shared/lib/index.ts';
import { CButton, CConfirm, CEmptyState, CPopover } from '../../../shared/ui/index.ts';
import { listKeydown, POPOVER_WIDTH } from '../queue-keys.ts';
import { NOTIFICATIONS_WORDS } from '../notifications-labels.ts';
import { useActRetry } from '../use-act-retry.ts';
import { usePopoverList } from '../use-popover-list.ts';
import { downloadRows, endedKey } from '../downloads-labels.ts';
import CDownloadsRow from './c-downloads-row/index.vue';

import type { DownloadRow } from '../downloads-labels.ts';
import type { ActiveDownload, DownloadLeftover, FailedDownload } from '@onart/contracts';

/**
 * `<c-downloads-popover v-model:open :anchor :files :rate />` — the downloads off the top bar's downloads icon: the head «Завантаження» with
 * «Очистити» while a failed download is listed (it takes the failures off the list; a stopped download is never cleared by it), then ONE list with no
 * sections, a row per model, repo, helper model or act (the app's update, the engine's install, llama.cpp's install: named by the words of its file's label) named by its model and role (`c-downloads-row`): the one that runs, the queued ones in the order
 * the chain takes them, the failed ones, the stopped ones («Зупинено», with ↻ «Продовжити» and the bin). With nothing to list, «Немає завантажень».
 * The × stops all of a row's files (`useDownloadStop`, with «Скасувати» in a toast); the acts are not drawn on another device, which only watches,
 * nor while the event stream is lost. ↑ ↓ Home End move over the rows, [Del] does the focused row's own act (stops it, drops the failure, asks
 * before the stopped file's bytes go), Esc closes. The pill owns `open`, `files` (the list `models.downloads` with the events patched in), `rate` and `stalled`.
 */
const props = defineProps<{
  /** What the popover hangs from: the pill's trigger. */
  anchor: HTMLElement | null;
  /** Every file queued or downloading, in the order of the chain. */
  files: readonly ActiveDownload[];
  /** Bytes a second now; null while unknown. */
  rate: number | null;
  /** The bytes stood still for a while: the speed says «стоїть». */
  stalled: boolean;
}>();
const open = defineModel<boolean>('open', { default: false });

const { orpc } = useStudioApi();
const { stop } = useDownloadStop();
const { retry } = useDownloadRetry();
const { retryAct } = useActRetry();
const ended = useEndedDownloads();
const { dismiss, dismissAll, remove } = useEndedActions();
const phone = useMediaQuery(PHONE_QUERY);
// the names of the models, only while the popover is open (the pill needs none)
const models = useQuery(orpc.models.list.queryOptions({ enabled: open }));
// another device only watches until its right «Моделі» is on: `models.cancelDownload`, `loras.cancelDownload` and `llm.cancelDownload` follow it
const modelsDoor = useModelsDoor();
const canCancel = computed(() => modelsDoor.value.open);
// an act (the update, the engine's or llama.cpp's install) is ended from this PC only
const { onPc } = useRemoteRights();

const { frozen, root, popover, rowElements } = usePopoverList('[data-queue-row]');
// the models and repos whose rows are unfolded into their files (this popover's own state; it folds with the page)
const unfolded = ref<ReadonlySet<string>>(new Set());
const rows = computed(() =>
  downloadRows(props.files, {
    names: modelNames(models.data.value),
    rate: props.rate,
    stalled: props.stalled,
    canCancel: canCancel.value,
    canStopActs: onPc,
    open: unfolded.value,
    failed: ended.data.value?.failed ?? [],
    leftovers: ended.data.value?.leftovers ?? [],
  }),
);
// the rows as drawn: an open model's files stand under it
const drawn = computed(() => rows.value.flatMap((row) => [row, ...row.children]));
const hasFailed = computed(() => (ended.data.value?.failed.length ?? 0) > 0);

/** The failure or the leftover a row of the ended kinds stands for, by its key. */
function endedOf(key: string): FailedDownload | DownloadLeftover | undefined {
  return (
    ended.data.value?.failed.find((one) => endedKey('failed', one) === key) ??
    ended.data.value?.leftovers.find((one) => endedKey('leftover', one) === key)
  );
}

/** A failed file's retry or a stopped file's «Продовжити»: queues it again; the `queued` event takes its row off the ended kinds. */
function retryRow(view: DownloadRow): void {
  const file = endedOf(view.key);
  if (frozen.value || file === undefined) {
    return;
  }
  // an act's file is fetched again by its act running again
  void (isActEnded(file) ? retryAct(file.catalog) : retry(file));
}

// the stopped file whose delete is asked about: its `.part` goes only on the user's word
// (the file stays when the question closes: the dialog closes before it reports «Видалити»)
const asking = ref<DownloadLeftover | null>(null);
const askOpen = ref(false);

// the question names the file as its row does and the bytes that go
const question = computed(() => {
  const file = asking.value;
  if (file === null) {
    return '';
  }
  const row = rows.value.find((one) => one.key === endedKey('leftover', file));
  return deleteQuestion(row?.name ?? file.name, file.received);
});

/** «Очистити» of the failed downloads: every failure is forgotten at once (their files are untouched) and the focus stays in the panel. */
function clearFailed(): void {
  if (!frozen.value && canCancel.value) {
    root.value?.focus({ preventScroll: true });
    void dismissAll(ended.data.value?.failed ?? []);
  }
}

/** A row's second act: a failure is dropped at once (its file is untouched), a stopped file asks before its `.part` is deleted. */
function removeRow(view: DownloadRow): void {
  const file = endedOf(view.key);
  if (frozen.value || file === undefined) {
    return;
  }
  if ('error' in file) {
    void dismiss(file);
  } else {
    asking.value = file;
    askOpen.value = true;
  }
}

/** The question's «Видалити»: deletes the stopped file's `.part`. */
function confirmDelete(): void {
  if (asking.value !== null) {
    void remove(asking.value);
  }
}

/** A model's (or repo's) row unfolds into its files, or folds back. */
function toggleRow(key: string): void {
  const next = new Set(unfolded.value);
  if (!next.delete(key)) {
    next.add(key);
  }
  unfolded.value = next;
}
const firstKey = computed(() => rows.value[0]?.key ?? null);

/** Hands the focus to the next row, else the previous, else the panel, when it sits in the row `key` that is about to leave: keys keep working. */
function keepFocus(key: string): void {
  const list = rowElements();
  const at = list.findIndex((row) => row.dataset.key === key);
  if (at >= 0 && list[at]?.contains(document.activeElement)) {
    (list[at + 1] ?? list[at - 1] ?? root.value)?.focus({ preventScroll: true });
  }
}

/** The row's ×: stops every file of the model (or repo) the row stands for, at once. */
function cancelRow(view: DownloadRow): void {
  const owned = props.files.filter((one) => ownerKey(one) === view.key);
  if (frozen.value || view.stop === undefined || owned.length === 0) {
    return;
  }
  keepFocus(view.key);
  for (const what of cancelsOf(owned)) {
    void stop(what);
  }
}

// a row that leaves with the focus in it (it landed, or a model's other files stopped with it) hands the focus to the panel
watch(
  () => props.files.length,
  async () => {
    await nextTick();
    if (open.value && root.value !== null && !root.value.contains(document.activeElement)) {
      root.value.focus({ preventScroll: true });
    }
  },
  { flush: 'post' },
);

/** Moves the focus between the rows, or does the focused row's own act (the focus stays inside, `keepFocus`). */
function onKeydown(event: KeyboardEvent): void {
  listKeydown(event, {
    handler: 'downloads',
    // the panel gives focus back to where it was, as Esc does
    close: () => {
      popover.value?.dismiss();
    },
    rows: rowElements(),
    isRowKey: (press) => shortcutPressed(press, 'queue-row') === 'queue.cancel-row',
    press: (key) => {
      const view = drawn.value.find((item) => item.key === key);
      if (view?.kind === 'running' || view?.kind === 'queued') {
        cancelRow(view);
      } else if (view?.remove !== undefined) {
        // the key on a failed or stopped download's row does what its second button does
        removeRow(view);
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
    :label="w().web.entities.workspace.look.icons.download"
    :width="POPOVER_WIDTH"
    keep="[role='alertdialog']"
  >
    <div
      ref="root"
      class="c-downloads-popover"
      tabindex="-1"
      data-popover-keys
      data-testid="downloads-popover"
      @keydown="onKeydown"
    >
      <div class="c-downloads-popover__head">
        <h2 class="c-downloads-popover__title">
          {{ w().web.entities.workspace.look.icons.download }}
        </h2>
        <c-button
          v-if="hasFailed && canCancel"
          class="c-downloads-popover__clear"
          compact
          quiet
          data-testid="downloads-clear"
          @click="clearFailed"
        >
          {{ NOTIFICATIONS_WORDS.clear }}
        </c-button>
      </div>
      <c-empty-state
        v-if="drawn.length === 0"
        icon="install"
        :text="w().web.widgets.cTopBar.downloads.empty"
        :hint="phone ? undefined : w().web.pages.pSettings.title"
        :kbd="phone ? undefined : shortcutKeys('window.settings')"
        data-testid="downloads-empty"
      />
      <ul
        v-else
        class="c-downloads-popover__list"
        role="list"
        :aria-label="w().web.entities.workspace.look.icons.download"
        data-testid="downloads-list"
      >
        <c-downloads-row
          v-for="view in drawn"
          :key="view.key"
          :view="view"
          :frozen="frozen"
          :first="view.key === firstKey"
          @stop="cancelRow"
          @retry="retryRow"
          @remove="removeRow"
          @toggle="toggleRow"
        />
      </ul>
    </div>
    <!-- the question stands in a layer of its own (it is teleported): a press in it is no outside press of the popover (`keep`) -->
    <c-confirm
      v-model:open="askOpen"
      :title="question"
      :confirm-label="ENDED_WORDS.delete"
      @confirm="confirmDelete"
    />
  </c-popover>
</template>

<style lang="sass" scoped>
// the head stays; only the list scrolls inside the panel's own max height
.c-downloads-popover
  +top-bar-popover

// the head: the title on the rows' label line, «Очистити» at the right edge while a failure is listed
.c-downloads-popover__head
  +top-bar-popover(head)
  min-height: size(icon-btn)
  +top-bar-popover(head-rule)

.c-downloads-popover__title
  +top-bar-popover(head-title)

.c-downloads-popover__clear
  +top-bar-popover(clear)

.c-downloads-popover__list
  flex: 1 1 auto
  min-height: 0
  overflow-y: auto
  overscroll-behavior: contain
  +stable-gutter
</style>
