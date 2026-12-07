<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref, watch } from 'vue';

import { CCatalogHardware } from '../../../features/settings-nav/index.ts';
import {
  civitaiMissing,
  fetchFact,
  isHubSort,
  LORA_SORT_OPTIONS,
  loraFields,
  noCivitaiForModel,
  useLoraDownloadsStore,
  useLoraHubView,
} from '../../../entities/lora/index.ts';
import { CLocalTypeSelect } from '../../../entities/local-models/index.ts';
import {
  blockOf,
  CDeleteAsks,
  deleteMenuEntry,
  useModelDelete,
} from '../../../features/model-delete/index.ts';
import {
  actsShown,
  catalogCuts,
  cutCount,
  listCount,
  refusedBy,
  useRowMenu,
  useWideSearch,
  wideStatus,
} from '../../../shared/lib/index.ts';
import { CCatalogPane, CRowMenu, folderAction, useCatalogHead } from '../../../shared/ui/index.ts';
import { useLoraList } from '../use-lora-list.ts';

import type { DoorState } from '../../../shared/lib/index.ts';
import type { CatalogRow, CatalogRowsView, MenuEntry } from '../../../shared/ui/index.ts';
import type { HubRepo } from '@onart/contracts';

/**
 * `<c-lora-catalog :model="id" :phone="phone" :refusal="…" @open @download @cancel />` — the list of the «LoRA» section, the same as «Моделі зображень»'s: the LoRAs of the model's hub bases and the files of the user's own the hub does not know. The head is the shared `c-catalog-head` (the type select of «Локальні моделі» first, the hardware banner under it;
 * search over the repo's name and author; the sort `Популярні | Вподобані | Нові | Оновлені` as a cycle button; the filter popover with «18+», «Сумісність», «Автор», «Базова
 * модель» — only for a model whose manifest names several bases —, «Ліцензія» and «Тригер-слова»; the toggle «Лише встановлені»; and a tag under the search for every field that
 * filters, so what the defaults hide is said, never hidden), the status line («133 LoRA | оновлено о 14:20») and, after a refused download, the reason as one
 * fact line, then one `c-catalog-card` per repo: likes and downloads on the name's line, the author, the licence and the release date (the repo's creation, the date that
 * sorts «Нові») with their icons, the marks and the number of files, the slot (a repo with one file acts on it; one with several has no button, its page holds them). A file the hub
 * does not know has the base model its header names in place of the author, «Свій файл» in the technical line and the check. The studio sorts, filters, narrows and cuts the list into
 * pages; the next page is asked for as the end marker nears. With Civitai chosen for a model whose family has no Civitai base name, the empty state says so. A list left empty by a text of three characters or more offers the search over all of Hugging Face (`c-hub-wide`; Enter in the search asks it too), whatever base model a LoRA names. The filters and the toggle are the view store's (also in `onart.lora-hub.filters`). A card opens the repo's page
 * (`open`, with the row of a file the hub does not know); a card of a repo with a file the studio downloaded has a context menu (right click, the menu key, a long press; PC only)
 * with «Видалити», red: it deletes at once and the toast «LoRA видалено» [Скасувати] brings the files back.
 * Test ids: `lora-catalog`, `lora-row-<repo>`… (the card's), `lora-status`, `lora-refusal`, `lora-empty`, `lora-list`, `lora-end`, `lora-wide`, `catalog-*` (the head's).
 */
const t = () => w().web.widgets.cSettingsLoras;
const props = defineProps<{
  /** The model whose hub bases to list. */
  model: string;
  /** Another device than this PC: it reads, and downloads and deletes while `door` is open (the folder stays the PC's). */
  phone: boolean;
  /** The door of the right «Моделі» for that device (`useModelsDoor`). */
  door?: DoorState | undefined;
  /** The last refusal of a download, as one fact line; null at rest. */
  refusal: string | null;
}>();
const emit = defineEmits<{
  open: [repo: string, local: HubRepo | null];
  download: [repo: string, path: string];
  cancel: [repo: string, path: string];
  /** The head's folder button: the folder the user drops a LoRA file into. */
  folder: [];
}>();

const view = useLoraHubView();
const downloads = useLoraDownloadsStore();

// «Базова модель» is offered once the studio has counted a base facet for this model (the counts come with the popover), or while a base is chosen
const countsBase = ref(false);
const choosesBase = computed(
  () => Array.isArray(view.filters.base) && view.filters.base.length > 0,
);
const fields = computed(() => loraFields(countsBase.value || choosesBase.value));
const cuts = computed(() => cutCount(fields.value, view.filters));

const list = useLoraList(
  () => props.model,
  () => ({ failures: downloads.failures, phone: props.phone, door: props.door }),
  () => catalogCuts(view.search, cuts.value, view.installed),
);
watch(list.facets, (now) => {
  if (now.length > 0) {
    countsBase.value = now.some((facet) => facet.field === 'base');
  }
});
watch(
  () => props.model,
  () => {
    countsBase.value = false;
  },
);

const { offer: wideOffer, submit: submitSearch } = useWideSearch(view);

const status = wideStatus(view, list, {
  fact: fetchFact,
  count: (total) => listCount(total, () => 'LoRA'),
});

const noneRow = () => ({ icon: 'lora', text: t().noLoras }) as const;

// a card of a repo with a file here, or of a file of his own, has a context menu: «Видалити», whoever placed the file
const deletion = useModelDelete();
/** The files a card deletes (what `loras.delete` takes): the repo's files that are here, or the one file of his own. */
const namesOf = (row: {
  here: readonly string[];
  local?: HubRepo | undefined;
}): readonly string[] => (row.local?.local === undefined ? row.here : [row.local.local.name]);
/** The catalog names the repos of the hub claim: a file placed by hand that a repo's file is by name and size has no row of its own. */
const claimed = computed(
  () => new Set(list.items.value.flatMap((row) => (row.local === undefined ? row.here : []))),
);
const rows = computed<CatalogRow[]>(() =>
  list.items.value
    .filter((row) => row.local?.local === undefined || !claimed.value.has(row.local.local.name))
    .map((row) => ({
      ...row,
      menu: actsShown(props) && refusedBy(props) === undefined && namesOf(row).length > 0,
    })),
);
const rowMenu = useRowMenu();
const { id: menuRepo, openId: openMenuId, ask: openMenu } = rowMenu;
/** The files the open menu deletes. */
const menuNames = computed(() => {
  const row = list.items.value.find((one) => one.id === menuRepo.value);
  return row === undefined ? [] : namesOf(row);
});
const menuEntries = computed<MenuEntry[]>(() => [
  deleteMenuEntry(blockOf(deletion, 'lora', menuNames.value)),
]);
function onMenu(action: string): void {
  if (action === 'delete' && menuNames.value.length > 0) {
    void deletion.remove('lora', [...menuNames.value]);
  }
}
function openCard(id: string): void {
  emit('open', id, list.items.value.find((one) => one.id === id)?.local ?? null);
}

const folderButton = computed(() =>
  folderAction(props.phone ? w().common.pcOnly : undefined, () => emit('folder')),
);
const { head, pickSort } = useCatalogHead(view, LORA_SORT_OPTIONS, isHubSort, {
  fields,
  facets: list.facets,
  providers: list.providers,
  action: folderButton,
});
// Civitai alone chosen for a family with no Civitai base name: the empty state says that, not the filters'
const noSource = computed(
  () =>
    civitaiMissing(fields.value, view.filters, list.listed.value) &&
    list.state.value.empty === 'filters',
);
const body = computed<CatalogRowsView>(() => ({
  rows: rows.value,
  list: noSource.value ? { ...list.state.value, empty: 'none' } : list.state.value,
  status: status.value,
  refusal: props.refusal,
  none: noSource.value ? { icon: 'lora', text: noCivitaiForModel() } : noneRow(),
  // the pick of Civitai is kept as stored (the head says it), so the empty state offers the way out: «Показати всі» clears the source
  offerAll: noSource.value,
  menuId: openMenuId.value,
}));
</script>

<template>
  <div class="c-lora-catalog" data-testid="lora-catalog">
    <c-catalog-pane
      v-model:search="view.search"
      @submit="submitSearch"
      v-model:filters="view.filters"
      v-model:installed="view.installed"
      v-model:filter-open="list.open.value"
      test-prefix="lora"
      :head="head"
      :body="body"
      :wide="list.items.value.length === 0 ? wideOffer : null"
      @retry="list.retry"
      @sort="pickSort"
      @expand="list.expand"
      @more="list.loadMore"
      @menu="openMenu"
      @open="openCard"
      @download="(id, file) => file !== undefined && emit('download', id, file)"
      @cancel="(id, file) => file !== undefined && emit('cancel', id, file)"
    >
      <template #tools><c-local-type-select /></template>
      <template #note><c-catalog-hardware /></template>
    </c-catalog-pane>
    <c-row-menu :menu="rowMenu" :entries="menuEntries" @action="onMenu" />
    <c-delete-asks :asks="deletion" />
  </div>
</template>

<style lang="sass" scoped>
.c-lora-catalog
  display: flex
  flex: 1
  flex-direction: column
</style>
