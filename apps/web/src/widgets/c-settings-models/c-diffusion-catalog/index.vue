<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { CCatalogHardware } from '../../../features/settings-nav/index.ts';
import {
  catalogStatus,
  DIFFUSION_SORT_OPTIONS,
  diffusionEmptyKind,
  diffusionFields,
  failureOf,
  isDiffusionSort,
  rowSlot,
  rowView,
  useDiffusionView,
} from '../../../entities/diffusion/index.ts';
import {
  groupWords,
  useModelDownloadsStore,
  useModelFiles,
} from '../../../entities/model-files/index.ts';
import { CLocalTypeSelect } from '../../../entities/local-models/index.ts';
import { deleteMenuEntry, useModelDelete } from '../../../features/model-delete/index.ts';
import {
  actsShown,
  catalogCuts,
  cutCount,
  listCount,
  modelNoun,
  refusedBy,
  useRowMenu,
  useWideSearch,
  wideStatus,
} from '../../../shared/lib/index.ts';
import { CCatalogPane, CRowMenu, folderAction, useCatalogHead } from '../../../shared/ui/index.ts';
import { useDiffusionList } from '../use-diffusion-list.ts';
import { useModelActions } from '../use-model-actions.ts';

import type { DoorState, EmptyKind } from '../../../shared/lib/index.ts';
import type {
  CatalogHeadAction,
  CatalogRow,
  CatalogRowsView,
  MenuEntry,
} from '../../../shared/ui/index.ts';

/**
 * `<c-diffusion-catalog :phone="phone" @open />` — the «Каталог» tab of the «Моделі зображень» section: the diffusion
 * models the studio can download and run, each marked by how the chosen files fit this PC. The head is the shared `c-catalog-head` (search over name and
 * maker; the sort `Популярні | Нові` as a cycle button; the filter popover with «Памʼять» — Лише VRAM / VRAM і RAM, the default / Усі —, «Розробник»,
 * «Ліцензія», «Розмір», and a tag under the search for every field that filters, so the red rows the default hides are said, never hidden), the status line
 * («15 моделей»), then one `c-catalog-card` per model: the mark at the first line's end (its tooltip names the numbers), the facts
 * (parameters, maker, licence) and the model's modes, the size still to fetch and the slot — install «Встановити (16,9GB)» → «у черзі» / «42%» and × → the
 * white check; a red row keeps its download. The studio sorts, filters, narrows and cuts the list into pages; the next page is asked for as the
 * end marker nears. The filters are the view store's (also in `onart.diffusion.filters`), so they outlive a visit to the card. With no GPU reading
 * «Памʼять» is not offered and no mark is drawn. A row opens the model's card (`open`); another device than this PC reads, downloads nothing.
 * A template the studio cannot build into a model yet is a row that opens nothing, says its reason in the technical line and has no install.
 * A card of an installed model has a context menu (right click, the menu key, a long press) with «Видалити», last and red: disabled
 * with its reason while a job needs the model («Іде генерація»); what stayed because another model needs it is said once in the status line. PC only.
 * Test ids: `diffusion-catalog`, `diffusion-row-<id>`… (the card's), `diffusion-status`, `diffusion-refusal`, `diffusion-empty`, `diffusion-list`, `diffusion-end`, `catalog-*` (the head's).
 */
const t = () => w().web.widgets.cSettingsModels;
const props = defineProps<{ phone: boolean; door?: DoorState | undefined }>();
const emit = defineEmits<{ open: [id: string, repo?: string] }>();

const view = useDiffusionView();
const downloads = useModelDownloadsStore();
const list = useDiffusionList(() => true);
// the file listing reads every model root and can take a while: the catalog reads it only while a download is on (its words and ×)
const watching = computed(
  () =>
    list.rows.value.some((row) => row.installed === 'downloading') ||
    Object.keys(downloads.run).length > 0,
);
const files = useModelFiles(watching);
const actions = useModelActions(() => files.data.value);

/** «Встановити» of a row: a Hugging Face repo not installed yet is installed (its file and the family's parts), any other model's chosen files are queued. */
function download(id: string): void {
  const hub = list.rows.value.find((row) => row.id === id)?.hub;
  void (hub === undefined ? actions.downloadModels([id]) : actions.installRepo(hub));
}

const hasGpu = computed(() => list.context.value?.gpuTotalMb !== null);
const fields = computed(() => diffusionFields(hasGpu.value));
const cuts = computed(() => cutCount(fields.value, view.filters));

/** «у черзі» / «42%» of every model in the listing, from the layout a model's files draw. */
const words = computed(() =>
  groupWords(files.data.value ?? [], {
    failures: downloads.failures,
  }),
);

/** What each row says: the card's words (remembered by the row) and the slot's. Rows come with the page that tells the PC they were judged for. */
const rows = computed<CatalogRow[]>(() => {
  const context = list.context.value;
  return context === null
    ? []
    : list.rows.value.map((entry) => {
        const slot = rowSlot(
          entry,
          {
            word: words.value.get(entry.id) ?? null,
            failure: failureOf(downloads.failures, entry.id),
          },
          props,
        );
        return {
          id: entry.id,
          name: entry.label,
          title: entry.id,
          ...rowView(entry, context),
          word: slot.word,
          hint: slot.title,
          size: slot.size,
          action: slot.action,
          label: slot.label,
          refused: slot.refused,
          // a file of his own has no «Видалити» and its reason row opens a page (the family is chosen there); so does a Hugging Face repo's, which says its reason there
          menu:
            actsShown(props) &&
            refusedBy(props) === undefined &&
            slot.action === 'installed' &&
            entry.local === undefined,
          closed:
            entry.unbuilt !== undefined && entry.local === undefined && entry.hub === undefined,
        };
      });
});

const { offer: wideOffer, submit: submitSearch } = useWideSearch(view);
/** A wide search says it is one, with how many repos Hugging Face found for the text. */
const found = wideStatus(
  view,
  {
    fetch: computed(() => list.latest.value?.fetch ?? { state: 'fresh' }),
    total: computed(() => list.latest.value?.total ?? 0),
    whole: list.whole,
    hidden: computed(() => list.latest.value?.hidden ?? 0),
  },
  { fact: () => [], count: (total) => listCount(total, modelNoun) },
);

const deletion = useModelDelete();
const status = computed(() => [
  ...(list.latest.value === undefined
    ? []
    : view.wide === null
      ? catalogStatus(list.latest.value, list.whole.value)
      : found.value),
  ...(deletion.note.value === null ? [] : [deletion.note.value.text]),
]);

/** A card opens by its id, and a Hugging Face repo's by its repo too (the studio opens a repo only a search found without that search). */
function openCard(id: string): void {
  emit('open', id, list.rows.value.find((entry) => entry.id === id)?.hub?.repo);
}

// ---- the installed model's context menu: «Видалити» ----
const rowMenu = useRowMenu();
const { id: menuId, openId: openMenuId, ask: openMenu } = rowMenu;
const menuEntries = computed<MenuEntry[]>(() =>
  menuId.value === null ? [] : [deleteMenuEntry(deletion.block('model', menuId.value))],
);
function onMenu(action: string): void {
  const id = menuId.value;
  if (action === 'delete' && id !== null) {
    void deletion.remove('model', [id]);
  }
}

/**
 * Which empty state to draw when there are no rows. The «Моделі зображень» page carries no `fetch` (it says nothing about freshness): only the page's presence is
 * passed, and a catalog the user cut nothing of that has no rows is the network's (`diffusionEmptyKind`).
 */
const empty = computed<EmptyKind>(() =>
  diffusionEmptyKind(
    list.latest.value !== undefined,
    list.rows.value.length,
    catalogCuts(view.search, cuts.value, view.installed),
  ),
);

const state = computed(() => ({ ...list.state.value, empty: empty.value }));

const noneRow = () => ({ icon: 'models', text: t().noModels }) as const;

const refusal = computed(() =>
  actions.refusal.value === null ? null : actions.refusal.value.join(', '),
);

/** The head's folder button: the two folders a model file of his own is dropped into (a whole file, a bare diffusion part). */
const dropFolders = (): readonly MenuEntry[] => [
  { value: 'checkpoints', label: t().dropWhole, icon: 'folder-open' },
  { value: 'diffusion_models', label: t().dropDiffusionOnly, icon: 'folder-open' },
];
const folderButton = computed<CatalogHeadAction>(() => ({
  ...folderAction(props.phone ? w().common.pcOnly : undefined, () => undefined),
  menu: dropFolders(),
  pick: (value) => {
    if (value === 'checkpoints' || value === 'diffusion_models') {
      void actions.openDrop(value);
    }
  },
}));
const { head, pickSort } = useCatalogHead(view, DIFFUSION_SORT_OPTIONS, isDiffusionSort, {
  fields,
  facets: list.facets,
  providers: list.providers,
  action: folderButton,
});
const body = computed<CatalogRowsView>(() => ({
  rows: rows.value,
  list: state.value,
  status: status.value,
  refusal: refusal.value,
  none: noneRow(),
  thumbIcon: 'models',
  menuId: openMenuId.value,
}));
</script>

<template>
  <div class="c-diffusion-catalog" data-testid="diffusion-catalog">
    <c-catalog-pane
      v-model:search="view.search"
      v-model:filters="view.filters"
      v-model:installed="view.installed"
      v-model:filter-open="list.open.value"
      test-prefix="diffusion"
      :head="head"
      :body="body"
      :wide="wideOffer"
      @submit="submitSearch"
      @sort="pickSort"
      @expand="list.expand"
      @more="list.loadMore"
      @menu="openMenu"
      @open="openCard"
      @download="download"
      @cancel="(id) => void actions.stop(id)"
      @retry="list.retry"
    >
      <template #tools><c-local-type-select /></template>
      <template #note><c-catalog-hardware /></template>
    </c-catalog-pane>
    <c-row-menu :menu="rowMenu" :entries="menuEntries" @action="onMenu" />
  </div>
</template>

<style lang="sass" scoped>
.c-diffusion-catalog
  display: flex
  flex: 1
  flex-direction: column
</style>
