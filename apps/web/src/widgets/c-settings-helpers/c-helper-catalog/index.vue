<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';

import {
  helperFacets,
  HELPER_SORT_OPTIONS,
  helperCard,
  helperFetchFact,
  helperFilters,
  isHelperSort,
  shownFields,
  useHelperDownloadsStore,
  useHelperFacets,
  useHelperList,
  useImageModels,
  useHelperView,
} from '../../../entities/helpers/index.ts';
import {
  catalogCuts,
  cutCount,
  narrowOf,
  PROVIDER_FACET_SCOPE,
  LOCAL_SOURCES,
  providerCounts,
  useCatalogFacets,
  useHubPages,
} from '../../../shared/lib/index.ts';
import {
  CLocalTypeSelect,
  isHelperType,
  useLocalTypeStore,
} from '../../../entities/local-models/index.ts';
import { CCatalogPane, folderAction, useCatalogHead } from '../../../shared/ui/index.ts';

import type { HelperKind } from '@onart/contracts';

import type { HelperQuery } from '../../../entities/helpers/index.ts';
import type { DoorState } from '../../../shared/lib/index.ts';
import type { CatalogRowsView } from '../../../shared/ui/index.ts';

/**
 * `<c-helper-catalog :phone="phone" :refusal="…" @open @download @cancel />` — the list of the «Допоміжні моделі» section, on the catalogs' one kit (`c-catalog-pane`): the shared head (search over a model's name, author and file; the sort
 * `Рекомендовані | Нові | За назвою | За розміром`; the filter popover with «Ліцензія», «Масштаб», «Архітектура» and «Тег», only the fields the kind shown holds a value in and no button when it holds none; the tags read as the cards' words; «Лише встановлені») with the type select of «Локальні моделі» first in the row (its helper kinds choose the one the list holds),
 * the status line and one card per model of the one kind the select holds («Збільшення», «Вирізка фону», «Декодери превʼю»; kept for the session). A card says ×scale, what pictures the model is for,
 * the licence word and the date, the size, and on its technical line the crown (a recommendation, never a choice) and what the model fixes, and, at the end, the slot: download → «у черзі» / «42%» and × → the white check; a row the engine cannot run or that has no direct file has no slot and says why. A card never picks (the cells above it do).
 * Test ids: `helper-catalog`, `helper-row-<id>`, `helper-status`, `helper-list`, `catalog-*` (the head's).
 */
const props = defineProps<{
  /** Another device than this PC: it reads and downloads nothing. */
  phone: boolean;
  /** The door of the right «Моделі» for a device that is not this PC (`useModelsDoor`). */
  door?: DoorState | undefined;
  /** The last refusal of a download, as one fact line; null at rest. */
  refusal: string | null;
}>();
const emit = defineEmits<{
  open: [id: string];
  download: [id: string];
  cancel: [id: string];
  /** The head's folder button: the folder of the kind shown. */
  folder: [kind: HelperKind];
}>();

const view = useHelperView();
// the kind shown is the type the tab's select chose (a pick of «Локальні моделі» that is not a helper kind never reaches this catalog)
const local = useLocalTypeStore();
const kind = computed<HelperKind>(() => (isHelperType(local.type) ? local.type : 'upscaler'));
const downloads = useHelperDownloadsStore();

// the fields the kind shown holds a value in (decoders and cut-outs hold none): asked of the kind alone, so a chosen filter never makes a field vanish
const kindOnly = computed(() => ({
  filters: { kind: [kind.value] },
  installed: false,
  narrow: '',
}));
const kindFacets = useHelperFacets(
  kindOnly,
  () => null,
  () => true,
);
const kindTags = useHelperFacets(
  kindOnly,
  () => ({ field: 'tag', all: true }),
  () => true,
);
const models = useImageModels();
const fields = computed(() =>
  shownFields(kindFacets.data.value, kindTags.data.value, models.data.value),
);

const query = computed<HelperQuery>(() => ({
  sort: view.sort,
  filters: helperFilters(view.filters, kind.value, fields.value),
  installed: view.installed,
  narrow: narrowOf(view.search),
}));
const list = useHelperList(query);
// the total without the toggle: asked only while it is on
const whole = useHelperList(
  () => ({ ...query.value, installed: false }),
  () => view.installed,
);
// while the sources are out of reach a picture the studio has not kept answers 503: the cards ask for none and show their icons
const offline = computed(() => list.data.value?.pages[0]?.fetch.state === 'offline');
const pages = useHubPages(
  list,
  () => catalogCuts(view.search, cutCount(fields.value, view.filters), view.installed),
  (row) =>
    helperCard(row, {
      failures: downloads.failures,
      phone: props.phone,
      door: props.door,
      offline: offline.value,
    }),
  {
    keyOf: (row) => row.id,
    whole: {
      data: whole.data,
      isPlaceholderData: whole.isPlaceholderData,
      on: () => view.installed,
    },
  },
);
const counts = useCatalogFacets(
  () => true,
  (scope, on) => useHelperFacets(query, scope, on),
);

// the head's provider choice: how many rows each provider has under the query
const providerFacets = useHelperFacets(
  query,
  () => PROVIDER_FACET_SCOPE,
  () => true,
);
const providers = computed(() =>
  providerCounts(providerFacets.data.value, LOCAL_SOURCES[kind.value]),
);

const status = computed(() => {
  const fetch = pages.fetch.value;
  return fetch === undefined
    ? []
    : helperFetchFact(
        fetch,
        new Date(),
        { n: pages.total.value, whole: pages.whole.value },
        pages.hidden.value,
      );
});

const folderButton = computed(() =>
  folderAction(props.phone ? w().common.pcOnly : undefined, () => emit('folder', kind.value)),
);
const { head, pickSort } = useCatalogHead(view, HELPER_SORT_OPTIONS, isHelperSort, {
  action: folderButton,
  fields,
  facets: computed(() => helperFacets(counts.facets.value)),
  providers,
});
const body = computed<CatalogRowsView>(() => ({
  rows: pages.items.value,
  list: pages.state.value,
  status: status.value,
  refusal: props.refusal,
  none: { icon: 'model-other', text: w().web.widgets.cSettingsHelpers.noModels },
}));
</script>

<template>
  <div class="c-helper-catalog" data-testid="helper-catalog">
    <c-catalog-pane
      test-prefix="helper"
      v-model:search="view.search"
      v-model:filters="view.filters"
      v-model:installed="view.installed"
      v-model:filter-open="counts.open.value"
      :head="head"
      :body="body"
      @sort="pickSort"
      @expand="counts.expand"
      @more="pages.loadMore"
      @retry="pages.retry"
      @open="(id) => emit('open', id)"
      @download="(id) => emit('download', id)"
      @cancel="(id) => emit('cancel', id)"
    >
      <template #tools><c-local-type-select /></template>
    </c-catalog-pane>
  </div>
</template>

<style lang="sass" scoped>
.c-helper-catalog
  display: flex
  flex: 1
  flex-direction: column
</style>
