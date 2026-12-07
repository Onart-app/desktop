<script setup lang="ts">
import { ANY_PROVIDER, offersShowAll, pickProvider, resetFilters } from '../../lib/index.ts';
import CCatalogHead from '../c-catalog-head/index.vue';
import CCatalogRows from '../c-catalog-rows/index.vue';
import CHubWide from '../c-hub-wide/index.vue';

import type { Filters } from '@onart/contracts';

import type { PressPoint } from '../../lib/index.ts';
import type { CatalogHeadView, CatalogRowsView } from './catalog-pane.ts';

/**
 * `<c-catalog-pane test-prefix="lora" v-model:search v-model:filters v-model:installed v-model:filter-open :head :body @sort @expand @more @retry @menu @open @download @cancel />` — the whole body of a
 * catalog section's list («Моделі зображень», «LoRA», «Асистент»): the shared head (`c-catalog-head`, in the section's gutter) over the rows (`c-catalog-rows`). The choices a catalog
 * remembers — the typed text, the filters, the «Лише встановлені» toggle — are v-models (`installed` undefined: no toggle), the popover's `filter-open` too; the rest the widget decides and gives in two
 * objects: `head` (the sorts and the chosen one, the fields, the counts) and `body` (the status line, the rows, the list's state, the empty state, the row whose menu is open).
 * Every event of the two comes up as it is (`submit`: Enter in the search); `wide` is the wide-search offer under the rows or the empty state (the «Асистент» and «LoRA» lists); the `tools` slot is the head's (a control that stands first in its row: the type select of «Локальні моделі»); the `note` slot stands between the head and the rows (the hardware note). A search's, the filters' or «Лише встановлені»'s empty state ends with «Показати всі» (`c-catalog-rows`), which clears all three; so does the catalog's own empty state when `body.offerAll` says its words are for a source the user picked. Nothing here knows a model or a repo.
 */
const props = defineProps<{
  testPrefix: string;
  head: CatalogHeadView;
  body: CatalogRowsView;
  /** The typed text a Hugging Face–wide search is offered for, under the rows or the empty state (`useWideSearch`); null offers none. A press asks as Enter in the search does (`submit`). */
  wide?: string | null | undefined;
}>();
const search = defineModel<string>('search', { required: true });
const filters = defineModel<Filters>('filters', { required: true });
const installed = defineModel<boolean | undefined>('installed', { default: undefined });
const filterOpen = defineModel<boolean>('filterOpen', { default: false });
/**
 * «Показати всі»: the empty state's next step takes every cut away, the text, every tag (back at how the catalog opens, as «Скинути» does:
 * `resetFilters`, the one reset of the kit's filters), the source (`resetFilters` leaves it to the head's icon, but an empty list must not stay cut by it) and «Лише встановлені».
 */
function showAll(): void {
  search.value = '';
  filters.value = pickProvider(
    props.head.fields,
    resetFilters(props.head.fields, filters.value),
    ANY_PROVIDER,
  );
  if (installed.value !== undefined) {
    installed.value = false;
  }
}
defineSlots<{ tools?: () => unknown; note?: () => unknown }>();
const emit = defineEmits<{
  sort: [sort: string];
  submit: [];
  expand: [field: string];
  more: [];
  /** The network's empty state asks the list again. */
  retry: [];
  /** The status line's button (`body.statusAction`). */
  statusAction: [];
  menu: [id: string, point: PressPoint, byTouch: boolean];
  open: [id: string];
  /** The slot's download of the row `id`, and the file the row says it acts on (a catalog's own: none for a row of several files). */
  download: [id: string, file: string | undefined];
  cancel: [id: string, file: string | undefined];
}>();
/** The file the row `id` says its slot acts on. */
const fileOf = (id: string): string | undefined =>
  props.body.rows.find((row) => row.id === id)?.file;
</script>

<template>
  <div class="c-catalog-pane__head">
    <c-catalog-head
      v-model:search="search"
      v-model:filters="filters"
      v-model:installed="installed"
      v-model:filter-open="filterOpen"
      v-bind="head"
      @update:sort="(sort) => emit('sort', sort)"
      @submit="emit('submit')"
      @expand="(field) => emit('expand', field)"
    >
      <template #tools><slot name="tools" /></template>
    </c-catalog-head>
  </div>
  <slot name="note" />
  <c-catalog-rows
    v-bind="body"
    :test-prefix="testPrefix"
    :offer-all="offersShowAll(body.list.empty, installed) || body.offerAll === true"
    @show-all="showAll"
    @more="emit('more')"
    @retry="emit('retry')"
    @status-action="emit('statusAction')"
    @menu="(id, point, byTouch) => emit('menu', id, point, byTouch)"
    @open="(id) => emit('open', id)"
    @download="(id) => emit('download', id, fileOf(id))"
    @cancel="(id) => emit('cancel', id, fileOf(id))"
  >
    <template #after>
      <c-hub-wide
        v-if="wide != null"
        :test-prefix="testPrefix"
        :text="wide"
        @press="emit('submit')"
      />
    </template>
  </c-catalog-rows>
</template>

<style lang="sass" scoped>
// the head stands in the section's gutter and stays at the top of the scrolling section while the rows pass under it; its fill is the window's own
// surface (the settings body's), so it hides the rows without being a box of its own; its controls take that surface's context
// (a section with something sticky above the catalog sets `--catalog-head-top` to its height)
.c-catalog-pane__head
  position: sticky
  top: var(--catalog-head-top, 0)
  z-index: z(raised)
  padding: space(3) space(4)
  +surface(bar)
</style>
