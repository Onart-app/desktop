<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { useActiveDownloads } from '../../../entities/downloads/index.ts';
import {
  afloatWords,
  fetchFact,
  isHubSort,
  LLM_SORT_OPTIONS,
  llmFields,
  modelsOf,
  useLlmDownloadsStore,
  useLlmView,
} from '../../../entities/llm/index.ts';
import { CLocalTypeSelect } from '../../../entities/local-models/index.ts';
import {
  blockOf,
  CDeleteAsks,
  deleteMenuEntry,
  useModelDelete,
} from '../../../features/model-delete/index.ts';
import {
  catalogCuts,
  cutCount,
  listCount,
  modelNoun,
  useRowMenu,
  useWideSearch,
  wideStatus,
} from '../../../shared/lib/index.ts';
import { CCatalogPane, CRowMenu, folderAction, useCatalogHead } from '../../../shared/ui/index.ts';
import { useLlmList } from '../use-llm-list.ts';

import type { DoorState } from '../../../shared/lib/index.ts';
import type { CatalogRow, CatalogRowsView, IconName, MenuEntry } from '../../../shared/ui/index.ts';
import type { LlmInstalled, LlmServerStatus } from '@onart/contracts';

/**
 * `<c-llm-catalog :phone="phone" :refusal="…" :models="installed" :helper-id="id" :helper-line="parts" @open @download @cancel @tune @restart @folder />` — the list of the
 * «Асистент» section, the same as «Моделі зображень»'s: the GGUF repos of the studio's catalog (the shortlist, the allow-listed authors, or a wide search over all of Hugging Face).
 * The head is the shared `c-catalog-head` (search over the repo's name and author; the sort `Рекомендовані | Популярні | Вподобані | Нові` as a cycle button; the filter popover with «Памʼять» — the
 * old «Підтримуються», the default —, «Розробник», «Сімейство», «Автор», «Квант», «Розмір», «Контекст», «Зір» and «Ліцензія»; the toggle «Лише встановлені»; and a tag under the search for every field that
 * filters, so what the defaults hide is said, never hidden), the status line (the freshness with the count — «64 моделі | оновлено о 14:20» — and, only when the assistant failed, its failure, `helperLine`: «Не запустилася | Не вистачає VRAM»,
 * with «Спробувати знову» at the line's end after a failed start) and one `c-catalog-card` per repo: likes, downloads and the memory mark on the name's line, the size label, the author, the context and the release date with their icons, the marks, the
 * recommended quant and the number of quants, the slot (download of the recommended quant → «у черзі» / «42%» and × → the white check). A downloaded card says only that it is downloaded: the catalog neither shows nor picks the helper's model (the parameters panel's cell does).
 * The head starts with the type select of «Локальні моделі» (`c-local-type-select`); the other server is set in «Хмарні моделі». The studio sorts, filters, narrows and cuts the list into pages; the next page is asked for as the end marker nears. The list ends with the
 * models the hub does not list (a file placed by hand): the studio's own `local` rows, counted, filtered and cut like the others; they open their own pages (`open`, kind `model`). A list left empty by a text of three characters or more offers the search over
 * all of Hugging Face (`c-hub-wide`; Enter in the search asks it too). A card of a model on this PC has a context menu (right click, the menu key, a long press; PC only): «Параметри» (the page), «Спробувати знову» on a
 * failed start, «Відкрити теку» and, last and red, «Видалити» (the studio deletes only what it downloaded; the helper's model is disabled with «Модель асистента»).
 * Test ids: `llm-catalog`, `llm-row-<id>`… (the card's), `llm-status`, `llm-refusal`, `llm-empty`, `llm-list`, `llm-end`, `llm-wide`, `catalog-*` (the head's).
 */
const t = () => w().web.widgets.cSettingsLlm;
const props = defineProps<{
  /** Another device than this PC: it reads and downloads nothing. */
  phone: boolean;
  /** The door of the right «Моделі» for a device that is not this PC (`useModelsDoor`). */
  door?: DoorState | undefined;
  /** The last refusal of a download, as one fact line; null at rest. */
  refusal: string | null;
  /** The models on this PC. */
  models: readonly LlmInstalled[];
  /** The installed id the helper runs while it is the studio's own: only «Спробувати знову» and the blocked «Видалити» know it. */
  helperId: string | undefined;
  server: LlmServerStatus | undefined;
  /** The helper's failure for the status line: its `c-facts` parts (none while it goes well) and whether it is a failure (the line then says `role="alert"`). */
  helperLine: { parts: readonly string[]; alert: boolean };
  /** Why «Спробувати знову» cannot work now (the memory is too short for the helper); null while it can. */
  restartOff?: string | null;
}>();
const emit = defineEmits<{
  open: [id: string, kind: 'repo' | 'model'];
  download: [repo: string, path: string];
  cancel: [repo: string, path: string];
  tune: [id: string];
  restart: [];
  /** A card's «Відкрити теку» (its model's id), or the head's folder button (none: the folder the user drops a model into). */
  folder: [id: string | undefined];
}>();

const view = useLlmView();
const downloads = useLlmDownloadsStore();
const deletion = useModelDelete();

const active = useActiveDownloads();
/** The files of each repo on the download chain: a row says so for a quant that is not its recommended one. */
const afloat = computed(() => afloatWords(active.data.value?.downloads ?? []));

const list = useLlmList(
  view,
  () => ({
    failures: downloads.failures,
    phone: props.phone,
    door: props.door,
    afloat: afloat.value,
  }),
  // the empty state counts the fields that cut the list, the source too: «Памʼять» is not offered without a GPU reading
  (hasGpu) => catalogCuts(view.search, cutCount(llmFields(hasGpu), view.filters), view.installed),
);
const fields = computed(() => llmFields(list.hasGpu.value));

/** The repo cards the list shows, by id: what a card says its models are (`here`). */
const cards = computed(() => new Map(list.items.value.map((card) => [card.id, card])));
/** The models on this PC a card stands for: a model's own card (a file placed by hand) is that model, a repo's is every model of it (by origin, or named by the hub as its quant), the other server's has none. */
function hereOf(id: string): LlmInstalled[] {
  const own = props.models.filter((model) => model.id === id);
  return own.length > 0 ? own : modelsOf(props.models, id, cards.value.get(id)?.here);
}

const { offer: wideOffer, submit: submitSearch } = useWideSearch(view);

/** The list's freshness and count: the strip's first group. */
const found = wideStatus(view, list, {
  fact: fetchFact,
  count: (total) => listCount(total, modelNoun),
});

// two groups: the list's freshness and count, then the assistant's state, whichever list is on
const status = computed(() => [
  ...found.value,
  ...props.helperLine.parts,
  ...(deletion.note.value === null ? [] : [deletion.note.value.text]),
]);

const noneRow = () => ({ icon: 'llm', text: t().noModels }) as const;

/** «Спробувати знову» at the strip's end while the studio's own assistant failed to start. */
const retry = computed(() =>
  props.server?.state === 'failed' && props.helperId !== undefined
    ? ({ icon: 'restart', label: w().common.retry, reason: props.restartOff ?? undefined } as const)
    : null,
);

// ---- the rows: the list's cards; the files of his own come in it as the studio's `local` rows, counted and cut like the rest ----
const rows = computed<CatalogRow[]>(() =>
  list.items.value.map((row) => ({ ...row, menu: !props.phone && hereOf(row.id).length > 0 })),
);

// ---- a card's context menu ----
const rowMenu = useRowMenu();
const { id: menuId, openId: openMenuId, ask: openMenu } = rowMenu;
const action = (value: string, label: string, icon: IconName): MenuEntry => ({
  value,
  label,
  icon,
});
/** «Спробувати знову» in a card's menu: disabled, its reason the hint, while the memory is too short for the helper. */
const restartEntry = (): MenuEntry => ({
  value: 'restart',
  label: w().common.retry,
  icon: 'restart',
  ...(props.restartOff == null ? {} : { disabled: true, hint: props.restartOff }),
});
const menuEntries = computed<MenuEntry[]>(() => {
  const id = menuId.value;
  if (id === null) {
    return [];
  }
  const here = hereOf(id);
  const failed =
    props.server?.state === 'failed' && here.some((model) => model.id === props.helperId);
  return [
    action('tune', t().tabs.params, 'tune'),
    ...(failed ? [restartEntry()] : []),
    ...(here.length === 0
      ? []
      : [
          action('folder', w().common.openFolder, 'folder-open'),
          deleteMenuEntry(
            blockOf(
              deletion,
              'llm',
              here.map((model) => model.id),
              props.helperId,
            ),
          ),
        ]),
  ];
});
function onMenu(value: string): void {
  const id = menuId.value;
  if (id === null) {
    return;
  }
  const here = hereOf(id);
  if (value === 'tune') {
    emit('tune', id);
  } else if (value === 'restart') {
    emit('restart');
  } else if (value === 'folder' && here[0] !== undefined) {
    emit('folder', here[0].id);
  } else if (value === 'delete') {
    void deletion.remove(
      'llm',
      here.map((model) => model.id),
    );
  }
}

function openCard(id: string): void {
  emit('open', id, props.models.some((model) => model.id === id) ? 'model' : 'repo');
}

const folderButton = computed(() =>
  folderAction(props.phone ? w().common.pcOnly : undefined, () => emit('folder', undefined)),
);
const { head, pickSort } = useCatalogHead(view, LLM_SORT_OPTIONS, isHubSort, {
  fields,
  facets: list.facets,
  providers: list.providers,
  action: folderButton,
});
const body = computed<CatalogRowsView>(() => ({
  rows: rows.value,
  list: list.state.value,
  status: status.value,
  alert: props.helperLine.alert,
  // only the assistant's group is the failure: the list's freshness keeps its own tone
  alertParts: { from: found.value.length, count: props.helperLine.parts.length },
  statusAction: retry.value,
  refusal: props.refusal,
  none: noneRow(),
  // a GGUF repo has no picture of its own: the row shows its author's, else the assistant's icon
  thumbIcon: 'llm',
  menuId: openMenuId.value,
}));
</script>

<template>
  <div class="c-llm-catalog" data-testid="llm-catalog">
    <c-catalog-pane
      v-model:search="view.search"
      v-model:filters="view.filters"
      v-model:installed="view.installed"
      v-model:filter-open="list.open.value"
      test-prefix="llm"
      :head="head"
      :body="body"
      :wide="list.items.value.length === 0 ? wideOffer : null"
      @sort="pickSort"
      @submit="submitSearch"
      @expand="list.expand"
      @more="list.loadMore"
      @retry="list.retry"
      @status-action="emit('restart')"
      @menu="openMenu"
      @open="openCard"
      @download="(id, file) => file !== undefined && emit('download', id, file)"
      @cancel="(id, file) => file !== undefined && emit('cancel', id, file)"
    >
      <template #tools><c-local-type-select /></template>
    </c-catalog-pane>
    <c-row-menu :menu="rowMenu" :entries="menuEntries" @action="onMenu" />
    <c-delete-asks :asks="deletion" />
  </div>
</template>

<style lang="sass" scoped>
.c-llm-catalog
  display: flex
  flex: 1
  flex-direction: column
</style>
