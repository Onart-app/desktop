<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import {
  CEmptyTrashAsk,
  CStorageBar,
  afterDownloads,
  freeableOf,
  freeLine,
  headOf,
  oldBytesOf,
  oldestTrash,
  oldRowsOf,
  useDiskSelection,
  useEmptyTrash,
  useStorageUsage,
} from '../../../entities/storage/index.ts';
import { modelNames, totalsOf } from '../../../entities/downloads/index.ts';
import { useSettingsNav } from '../../../features/settings-nav/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import { f, w } from '../../../shared/i18n/index.ts';
import { isLoopbackHost } from '../../../shared/lib/index.ts';
import { CButton, CDivider, CIcon, CNavRow, CPopover } from '../../../shared/ui/index.ts';
import CDownloadsRow from '../c-downloads-popover/c-downloads-row/index.vue';
import { downloadRows } from '../downloads-labels.ts';
import { POPOVER_WIDTH } from '../queue-keys.ts';

import type { ActiveDownload } from '@onart/contracts';

/**
 * `<c-disk-popover v-model:open :anchor :files />` — the disk window off the top bar's disk pill (a bottom sheet on the phone): «Onart займає» with the total and the drive's free room (the orange mark when it is short),
 * the bar by kind with its legend of the four largest, then under a hairline «Можна звільнити · N» with the two things that can go without choosing a file: «Старі збірки та кеш рушія» (their size, and the builds' count; a press opens
 * «Дисковий простір» with those builds and the wheels ticked) and «Кошик» (its size and the oldest frame's day, with «Спорожнити», which asks first; the PC's act); with nothing to free the head says «нічого». While files download,
 * «Завантаження · ще N» lists them as the downloads window does, with «лишиться N» in the warning tone when the downloads would leave under a tenth of the drive free. The last row, «Дисковий простір»,
 * opens the section. The pill owns `open` and `files`; the window reads `storage.usage` itself.
 */
const props = defineProps<{
  /** What the popover hangs from: the pill's trigger. */
  anchor: HTMLElement | null;
  /** Every file queued or downloading, in the order of the chain. */
  files: readonly ActiveDownload[];
}>();
const open = defineModel<boolean>('open', { default: false });

/** How many of the largest kinds the window's legend names. */
const LEGEND_KINDS = 4;

const { orpc } = useStudioApi();
const usage = useStorageUsage();
const settings = useSettingsNav();
const selection = useDiskSelection();
const trash = useEmptyTrash();
// a delete is the PC's own; another device reads the window and opens the section
const pc = isLoopbackHost(window.location.hostname);
// the downloads' names, only while the window is open
const models = useQuery(orpc.models.list.queryOptions({ enabled: open }));

const words = () => w().web.widgets.cTopBar.disk;
const head = computed(() => headOf(usage.data.value));
const freeable = computed(() => freeableOf(usage.data.value?.items ?? []));
const oldest = computed(() =>
  usage.data.value === undefined ? null : oldestTrash(usage.data.value),
);
const remaining = computed(() => totalsOf(props.files, 0).remaining);
const leaves = computed(() => afterDownloads(head.value.drive, remaining.value));
const rows = computed(() =>
  downloadRows(props.files, {
    names: modelNames(models.data.value),
    rate: null,
    stalled: false,
    canCancel: false,
    canStopActs: false,
    open: new Set(),
    failed: [],
    leftovers: [],
  }),
);

/** «Старі збірки та кеш рушія»: the section opens with those builds and wheels ticked (on the PC; another device only reads). */
function openBuilds(): void {
  if (pc) {
    selection.add(oldRowsOf(freeable.value).map((item) => item.key));
  }
  openSection();
}

/** The foot row: «Дисковий простір» opens the section and the window closes. */
function openSection(): void {
  open.value = false;
  settings.open('other', 'disk');
}
</script>

<template>
  <c-popover
    v-model:open="open"
    :anchor="anchor"
    :label="w().web.entities.storage.title"
    :width="POPOVER_WIDTH"
    keep="[role='alertdialog']"
  >
    <div class="c-disk-popover" data-testid="disk-popover">
      <div class="c-disk-popover__block">
        <div class="c-disk-popover__line">
          <span class="c-disk-popover__label">{{ w().web.entities.storage.onartTakes }}</span>
        </div>
        <div class="c-disk-popover__line">
          <span class="c-disk-popover__figure">{{
            head.counting
              ? w().web.entities.storage.counting
              : head.notCounted
                ? w().web.entities.storage.notCounted
                : f().gb(head.onart)
          }}</span>
          <span v-if="freeLine(head.drive) !== null" class="c-disk-popover__free">
            {{ freeLine(head.drive) }}
            <c-icon v-if="head.short" class="c-disk-popover__warn" name="alert" />
          </span>
        </div>
        <c-storage-bar :shares="head.shares" :legend="LEGEND_KINDS" />
      </div>
      <c-divider />
      <div class="c-disk-popover__block" data-testid="disk-popover-freeable">
        <span class="c-disk-popover__label">
          {{ w().web.entities.storage.freeable }} ·
          {{ freeable.total > 0 ? f().gb(freeable.total) : w().web.entities.storage.nothing }}
        </span>
      </div>
      <button
        v-if="oldBytesOf(freeable) > 0"
        class="c-disk-popover__row"
        type="button"
        data-testid="disk-popover-builds"
        @click="openBuilds"
      >
        <c-icon class="c-disk-popover__icon" name="engine" />
        <span class="c-disk-popover__main">
          <span class="c-disk-popover__name">{{ words().oldBuilds }}</span>
          <span v-if="freeable.builds.length > 0" class="c-disk-popover__hint">{{
            words().builds(freeable.builds.length)
          }}</span>
        </span>
        <span class="c-disk-popover__size">{{ f().gb(oldBytesOf(freeable)) }}</span>
        <c-icon class="c-disk-popover__icon" name="chevron-right" />
      </button>
      <div
        v-if="freeable.trashBytes > 0"
        class="c-disk-popover__row"
        data-testid="disk-popover-trash"
      >
        <c-icon class="c-disk-popover__icon" name="trash" />
        <span class="c-disk-popover__main">
          <span class="c-disk-popover__name">{{ words().trash }}</span>
          <span v-if="oldest !== null" class="c-disk-popover__hint">{{
            words().oldest(f().day(oldest))
          }}</span>
        </span>
        <span class="c-disk-popover__size">{{ f().gb(freeable.trashBytes) }}</span>
        <c-button
          v-if="pc"
          compact
          quiet
          danger
          data-testid="disk-popover-empty"
          @click="trash.empty(freeable.trashBytes)"
        >
          {{ w().web.entities.storage.emptyConfirm }}
        </c-button>
      </div>
      <template v-if="rows.length > 0">
        <c-divider />
        <div class="c-disk-popover__block c-disk-popover__line">
          <span class="c-disk-popover__label">{{ words().downloads(f().gb(remaining)) }}</span>
          <span
            v-if="leaves?.short === true"
            class="c-disk-popover__leaves"
            data-testid="disk-leaves"
          >
            <c-icon class="c-disk-popover__warn" name="alert" />{{
              words().leaves(f().gb(leaves.left))
            }}
          </span>
        </div>
        <ul class="c-disk-popover__list" role="list">
          <c-downloads-row
            v-for="view in rows"
            :key="view.key"
            :view="view"
            :frozen="false"
            :first="false"
          />
        </ul>
      </template>
      <c-divider />
      <c-nav-row
        icon="on-disk"
        :label="w().web.entities.storage.title"
        data-testid="disk-popover-open"
        @click="openSection"
      />
    </div>
    <c-empty-trash-ask :ask="trash.ask" />
  </c-popover>
</template>

<style lang="sass" scoped>
.c-disk-popover
  display: flex
  flex-direction: column
  min-height: 0
  overflow-y: auto
  +top-bar-popover

.c-disk-popover__block
  display: flex
  flex-direction: column
  gap: space(2)
  +page-padding

.c-disk-popover__line
  display: flex
  align-items: baseline
  justify-content: space-between
  gap: space(3)
  min-width: 0

.c-disk-popover__label
  +text(label)

.c-disk-popover__figure
  +text(figure)
  font-variant-numeric: tabular-nums

.c-disk-popover__free,
.c-disk-popover__leaves
  display: inline-flex
  align-items: center
  gap: space(1)
  white-space: nowrap
  +text(hint)

// the warning is orange and an icon: it never colours text
.c-disk-popover__warn
  flex: none
  color: signal(warning)

.c-disk-popover__row
  display: flex
  align-items: center
  gap: space(3)
  width: 100%
  min-height: size(menu-row-sheet)
  text-align: left
  +page-padding
  +hover-layer

.c-disk-popover__icon
  flex: none
  +tone(2, icon)

.c-disk-popover__main
  display: flex
  flex: 1
  flex-direction: column
  min-width: 0

.c-disk-popover__name
  +text(value)
  +truncate

.c-disk-popover__hint
  +text(hint)
  +truncate

.c-disk-popover__size
  flex: none
  +text(value)
  font-variant-numeric: tabular-nums

.c-disk-popover__list
  margin: 0
  padding: 0
  list-style: none
</style>
