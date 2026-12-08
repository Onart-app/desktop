<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import {
  CEmptyTrashAsk,
  filtersOf,
  freeableOf,
  headOf,
  isTickable,
  largestOf,
  oldRowsOf,
  readOnlyOf,
  rowsOf,
  shareOf,
  tickedOf,
  useDiskSelection,
  useEmptyTrash,
  useStorageUsage,
} from '../../entities/storage/index.ts';
import { CDeleteAsks } from '../../features/model-delete/index.ts';
import { CTransferBlock } from '../../features/transfer/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { isLoopbackHost } from '../../shared/lib/index.ts';
import { CConfirm, CDivider, CPageRow, CSegmented, CSettingsGate } from '../../shared/ui/index.ts';
import CDiskBar from './c-disk-bar/index.vue';
import CDiskHead from './c-disk-head/index.vue';
import CDiskPeriod from './c-disk-period/index.vue';
import CDiskReadonly from './c-disk-readonly/index.vue';
import CDiskRow from './c-disk-row/index.vue';
import { countingPlaces, labelOf, lineOf, stateOf } from './disk-rows.ts';
import { useDiskDelete } from './use-disk-delete.ts';

import type { DiskFilter } from '../../entities/storage/index.ts';

/**
 * `<c-settings-disk />` — the section «Дисковий простір» (the page: what to free). From the top: the head (`c-disk-head`: what Onart takes, the drive's free room, the bar by kind, and «Можна звільнити» with
 * «Старі збірки» and «Кошик»), after it the one row of moving to another PC (`c-transfer-block`: «Налаштування | Галерея», each with «Експорт» and «Імпорт»), the period of the automatic emptying right under it (`c-disk-period`), the list «Що займає місце» with its filter (Усе, Моделі, Рушії, Колекції, Кеш; a filter with no row is not drawn, and with only «Усе» left none) and every row Onart keeps from the
 * largest (`c-disk-row`: a press ticks a row he can delete, a trash row's press asks to empty it, a locked row says why), and the folded group of the read-only folders (`c-disk-readonly`). While rows are ticked the bar at the foot (`c-disk-bar`) deletes them at once through each row's own delete, with one toast and one «Скасувати» (`useDiskDelete`); an
 * engine build asks first. Before the first count the head says «Рахується…» and the list is a skeleton. Deleting is this PC's: another device reads the same rows with no tick, no bar and no
 * button. The rows come from `storage.usage` (the studio's snapshot, patched by `storage.changed`), never from a walk here; every disk figure the page shows (the ticked sum, a row's share) is the storage view's.
 */
const usage = useStorageUsage();
// the device decides, never the width: a delete is the PC's own
const pc = isLoopbackHost(window.location.hostname);

const selection = useDiskSelection();
const deletion = useDiskDelete();
const trash = useEmptyTrash();

const filter = ref<DiskFilter>('all');
const items = computed(() => usage.data.value?.items ?? []);
const places = computed(() => usage.data.value?.places ?? []);
const head = computed(() => headOf(usage.data.value));
const freeable = computed(() => freeableOf(items.value));
const readOnly = computed(() =>
  usage.data.value === undefined ? null : readOnlyOf(usage.data.value),
);
const filters = computed(() => filtersOf(items.value));
const rows = computed(() => rowsOf(items.value, filter.value));
const largest = computed(() => largestOf(rows.value));
const counting = computed(() => countingPlaces(places.value));
const ticked = computed(() => tickedOf(items.value, selection.picked));

// a filter that lost its rows falls back to «Усе»; a tick whose row went (a recount) or cannot be ticked is dropped
watch(filters, (list) => {
  if (!list.includes(filter.value)) {
    filter.value = 'all';
  }
});
watch(
  items,
  (list) => {
    // before the studio answers there are no rows to judge the ticks by (the window's «Старі збірки» ticks come first)
    if (usage.data.value === undefined) {
      return;
    }
    selection.keep(new Set(list.filter((item) => isTickable(item, pc)).map((item) => item.key)));
  },
  { immediate: true },
);

const filterOptions = computed(() =>
  filters.value.map((one) => ({ value: one, label: w().web.widgets.cSettingsDisk.filters[one] })),
);

/** «Старі збірки та кеш»: ticks every engine build that is not in force and the wheels a stopped install keeps. */
function tickBuilds(): void {
  selection.add(oldRowsOf(freeable.value).map((item) => item.key));
}

/** A press on a row: ticks the one he can delete, asks to empty the trash for the trash row. */
function press(key: string): void {
  const item = items.value.find((one) => one.key === key);
  if (item === undefined) {
    return;
  }
  if (isTickable(item, pc)) {
    selection.toggle(key);
  } else if (item.lock === 'trash' && pc) {
    void trash.empty(freeable.value.trashBytes);
  }
}

const buildOpen = computed({
  get: () => deletion.buildAsk.open.value,
  set: deletion.buildAsk.setOpen,
});
const buildTitle = computed(() => {
  const names = deletion.buildAsk.subject.value;
  const words = w().web.widgets.cSettingsDisk;
  return names.length === 1 ? words.buildAskOne(names[0] ?? '') : words.buildAskMany(names.length);
});
</script>

<template>
  <c-settings-gate :pending="usage.isPending.value" :failed="usage.isError.value">
    <div class="c-settings-disk" data-testid="settings-disk">
      <c-disk-head
        :head="head"
        :freeable="freeable"
        :pc="pc"
        @tick-builds="tickBuilds"
        @empty-trash="trash.empty(freeable.trashBytes)"
      />
      <div class="c-settings-disk__list">
        <c-transfer-block />
        <c-divider />
        <c-disk-period />
        <c-divider />
        <div class="c-settings-disk__head">
          <div class="c-settings-disk__title">
            <span class="c-settings-disk__name">{{ w().web.widgets.cSettingsDisk.listTitle }}</span>
            <span v-if="rows.length > 0" class="c-settings-disk__hint">{{
              pc
                ? w().web.widgets.cSettingsDisk.listHint
                : w().web.widgets.cSettingsDisk.listReadOnly
            }}</span>
          </div>
          <c-segmented
            v-if="filterOptions.length > 0"
            v-model="filter"
            :options="filterOptions"
            :label="w().web.widgets.cSettingsDisk.listTitle"
            data-testid="disk-filter"
          />
        </div>
        <c-divider />
        <template v-if="head.counting">
          <c-page-row v-for="n in 3" :key="n"
            ><span class="c-settings-disk__wait" data-testid="disk-wait"
          /></c-page-row>
        </template>
        <c-disk-row
          v-for="item in rows"
          :key="item.key"
          :state="stateOf(item, pc)"
          :kind="item.kind"
          :label="labelOf(item)"
          :line="lineOf(item, counting)"
          :holders="item.usedBy"
          :bytes="item.bytes"
          :share="shareOf(item.bytes, largest)"
          :ticked="selection.picked.has(item.key)"
          @press="press(item.key)"
        />
        <template v-if="readOnly !== null && readOnly.places.length > 0">
          <c-divider />
          <c-disk-readonly :group="readOnly" />
        </template>
        <c-disk-bar
          v-if="pc"
          :count="ticked.items.length"
          :bytes="ticked.bytes"
          :busy="deletion.busy.value"
          @clear="selection.clear()"
          @delete="deletion.run(ticked.items)"
        />
      </div>
      <c-empty-trash-ask :ask="trash.ask" />
      <c-delete-asks :asks="deletion" />
      <c-confirm
        v-model:open="buildOpen"
        :title="buildTitle"
        :confirm-label="w().common.delete"
        @confirm="deletion.buildAsk.confirm()"
      />
    </div>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
.c-settings-disk
  display: flex
  flex-direction: column

.c-settings-disk__list
  display: flex
  flex-direction: column

.c-settings-disk__head
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(3)
  +page-padding

.c-settings-disk__title
  display: flex
  flex: 1 1 auto
  flex-direction: column
  gap: space(1)
  min-width: 0

.c-settings-disk__name
  +text(value)

.c-settings-disk__hint
  +text(hint)

// the first count is not done: three quiet lines stand where the rows will
.c-settings-disk__wait
  display: block
  height: size(cell-min-h)
  border-radius: radius(sm)
  +track
</style>
