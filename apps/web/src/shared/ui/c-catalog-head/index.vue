<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, onBeforeUnmount, ref, watch } from 'vue';

import {
  ActEnded,
  clearFilter,
  filterTags,
  isFiltering,
  offeredFields,
  pickProvider,
  PROVIDER_WORDS,
  providerChoice,
  resetFilters,
  setFilter,
} from '../../lib/index.ts';
import { SORT_ICONS } from '../c-catalog-pane/catalog-pane.ts';
import CFilterPopover from '../c-filter-popover/index.vue';
import CFilterTag from '../c-filter-tag/index.vue';
import CIconButton from '../c-icon-button/index.vue';
import CMenu from '../c-menu/index.vue';
import CSearchField from '../c-search-field/index.vue';
import CSourceChoice from '../c-source-choice/index.vue';
import { showToast } from '../c-toast-host/toasts.ts';

import type { Facet, Filters } from '@onart/contracts';

import type { CatalogHeadAction, SortOption } from '../c-catalog-pane/catalog-pane.ts';

import type { CatalogField, FilterTag, ProviderCount } from '../../lib/index.ts';
import type { MenuEntry } from '../c-menu/menu-model.ts';

/**
 * `<c-catalog-head :search :sorts :sort :fields :filters :facets v-model:filter-open @update:search @update:sort @update:filters @expand />`
 * — the one head of every catalog, «Асистент», «LoRA» and «Моделі зображень»: the search across the
 * full width (a plain field with no fill: the icon, the typed text, a clear × inside; what is typed is applied 150 ms after the last key, Enter at once and
 * says `submit`), and at the row's end two 32 px icon buttons (the whole row is 32 px, a finger target on the phone, where the search takes a row of its own: one height for every control of it; the pane keeps the head pinned) — the sort (an icon button showing the chosen sort's icon, its tooltip «Сортування»; a press opens the shared `c-menu` of the sorts: a choice row each with its icon and
 * word, the chosen one on the control fill, a pick applies it and closes the menu) and the filter (`filter`, opens `c-filter-popover`; a dot in the accent while any field differs from how the catalog opens), and, where the catalog has the choice (`installed` is set), a third: the toggle «Лише встановлені» (`installed-only`, stays pressed: its tooltip names the action, the
 * pressed look is the state, like «Прозорий фон»; the caller narrows the same list by files on disk and the counts follow). Under the row, only while a field differs from how the catalog opens (a field at its rest is no tag), its tags (`c-filter-tag`, one per field, × returns the field to its rest) and, from two
 * tags, «Скинути» (every field back at its rest). The head holds no data: the caller maps its
 * entity to `fields` (the labels, words and the order of its values), keeps `filters` and refetches on every `update:*`; the counts
 * come in `facets` (asked whenever the catalog is on screen, so the button knows if there is a choice), and `expand` asks for a long field's whole list the moment it becomes the popover's current field (its search stands there at once and the list grows as it scrolls). The section places it.
 * Where the catalog has the `provider` field and `providers` (the rows each provider has), the row also holds the provider choice before the search, the search being what it narrows (`catalog-provider`): the source is an icon button showing the chosen provider's logo, or for «Усі» the stack of the logos of the sources that have rows (`c-provider-stack`, the one with most rows on top; tooltip «Джерело: усі»), that opens a menu of «Усі» (the same stack) and every source the catalog can have with its logo and count, 0 included, the largest count first; a pick is `filters.provider`; the source is chosen only here, so the popover has no «Джерело» field. The popover draws only the fields that offer a choice (`offeredFields`: two or more values with rows, or a chosen value), and with none to draw the filter button is not drawn.
 * `action` is the one way a catalog adds a button of its own at the row's very end — the folder where a model of its kind is dropped: an icon, its name (the tooltip), a `reason` that refuses it, and a press that calls its `press` or opens its menu. The head knows nothing of what it opens. Test ids: `catalog-search`, `catalog-sort`, `catalog-filter`, `catalog-installed`, `catalog-action`,
 * `catalog-tag-<field>`, `catalog-reset`. The `tools` slot stands first in the row, before the source and the search, which takes the room left: a catalog's own control that narrows the list before the filters (the helper models' kind).
 */
const props = withDefaults(
  defineProps<{
    /** The applied search text. */
    search: string;
    placeholder?: string;
    /** The sorts in the order the menu lists them, each with its icon and word. */
    sorts: readonly SortOption[];
    sort: string;
    /** The sort control's name: «Сортування». */
    sortLabel?: string | undefined;
    fields: readonly CatalogField[];
    filters: Filters;
    /** The counts of the fields; empty until the popover has asked. */
    facets?: readonly Facet[];
    /** How many rows each provider has under the catalog's query (the head's choice of provider; `filters.provider` is its state): left out, the catalog has no such choice. */
    providers?: readonly ProviderCount[];
    /** The «Лише встановлені» toggle's state; left out (`undefined`), the catalog has no such toggle and the row ends with the filter. */
    installed?: boolean | undefined;
    /** The toggle's name, its tooltip: the action. */
    installedLabel?: string | undefined;
    /** The catalog's own button at the row's end; left out, the row has none. */
    action?: CatalogHeadAction | undefined;
  }>(),
  {
    facets: () => [],
    providers: () => [],
    installed: undefined,
    action: undefined,
  },
);

const sortText = computed(() => props.sortLabel ?? w().web.shared.ui.catalogHead.sort);
const installedText = computed(
  () => props.installedLabel ?? w().web.shared.ui.catalogHead.installedOnly,
);
defineSlots<{
  /** A catalog's own control between the search and the sort (the helper models' kind select); none leaves the row as it was. */
  tools?: () => unknown;
}>();
const emit = defineEmits<{
  'update:search': [text: string];
  /** Enter in the search (the typed text is applied first): the wide search over the whole hub, where a catalog has one. */
  submit: [];
  'update:sort': [sort: string];
  'update:filters': [filters: Filters];
  /** The «Лише встановлені» toggle was pressed: the state it takes. */
  'update:installed': [installed: boolean];
  /** A long field became current in the popover: its whole list is wanted in `facets`. */
  expand: [field: string];
}>();
/** Whether the filter popover is open: the caller asks for the counts while it is, and after each change. */
const filterOpen = defineModel<boolean>('filterOpen', { default: false });

const filterButton = ref<{ $el: HTMLElement } | null>(null);
const anchor = computed(() => filterButton.value?.$el ?? null);
const sortButton = ref<{ $el: HTMLElement } | null>(null);
const sortAnchor = computed(() => sortButton.value?.$el ?? null);
const sortOpen = ref(false);
const actionButton = ref<{ $el: HTMLElement } | null>(null);
const actionAnchor = computed(() => actionButton.value?.$el ?? null);
const actionOpen = ref(false);
/** A press on the catalog's own button: what it does, or the menu it opens. */
function onAction(one: CatalogHeadAction): void {
  if (one.menu === undefined) {
    one.press?.();
  } else {
    actionOpen.value = !actionOpen.value;
  }
}
/** The chosen sort's icon is the button's own. */
const sortIcon = computed(
  () => props.sorts.find((one) => one.value === props.sort)?.icon ?? SORT_ICONS.recommended,
);
/** The sorts as the menu's choice rows: each its icon and its word. */
const sortEntries = computed<readonly MenuEntry[]>(() =>
  props.sorts.map(({ value, label, icon }) => ({
    value,
    label,
    ...(icon === undefined ? {} : { icon }),
  })),
);
const tags = computed(() => filterTags(props.fields, props.filters));
let gone = false;
onBeforeUnmount(() => {
  gone = true;
});
/**
 * A tag's ×: the field goes back to its rest at once and «Прибрано: <tag>» offers «Скасувати», which puts back just that
 * field's choice over what the filters hold by then. The search's clear and «Скинути» keep no undo.
 */
function removeTag(tag: FilterTag): void {
  const held = props.filters[tag.field] ?? [];
  const flip = (next: () => Filters) => (): void => {
    // the head is gone (the user left the catalog): nobody holds the filters any more, so the act ends instead of reading as done
    if (gone) {
      throw new ActEnded();
    }
    emit('update:filters', next());
  };
  const clear = flip(() => clearFilter(props.fields, props.filters, tag.field));
  clear();
  showToast({
    text: w().web.shared.ui.catalogHead.removed(tag.text),
    mark: 'detach',
    undo: flip(() => setFilter(props.fields, props.filters, tag.field, held)),
    redo: clear,
  });
}
// the fields the popover draws: those with a choice, never the provider (the icon beside the search owns it); none, no filter button
const offered = computed(() => offeredFields(props.fields, props.facets, props.filters));
// the button went away under an open popover (the counts narrowed the list to nothing): the popover goes with it
watch(offered, (now) => {
  if (now.length === 0) {
    filterOpen.value = false;
  }
});

// the source choice: one state with the filter's «Джерело» (`filters.provider`); `c-source-choice` is the button and its menu
const provider = computed(() => providerChoice(props.fields, props.filters, props.providers));
const sourceChoices = computed(() =>
  provider.value.choices.map(({ provider: value, count }) => ({
    value,
    label: PROVIDER_WORDS[value],
    mark: value,
    meta: String(count),
  })),
);
const total = computed(() => provider.value.choices.reduce((sum, one) => sum + one.count, 0));
const providerLabel = computed(() =>
  provider.value.chosen === undefined
    ? `${w().web.shared.lib.catalogQuery.providerLabel}: ${w().common.all.toLowerCase()}`
    : `${w().web.shared.lib.catalogQuery.providerLabel}: ${PROVIDER_WORDS[provider.value.chosen]}`,
);
const dotted = computed(() => isFiltering(props.fields, props.filters));
const RESET_FROM = 2;
</script>

<template>
  <div class="c-catalog-head">
    <div class="c-catalog-head__row" :class="{ 'c-catalog-head__row_tools': $slots.tools }">
      <slot name="tools" />
      <c-source-choice
        v-if="provider.form === 'menu'"
        :choices="sourceChoices"
        :chosen="provider.chosen"
        :all="{ label: w().common.all, meta: String(total), stack: provider.stack }"
        :label="providerLabel"
        class="c-catalog-head__button"
        :class="{
          'c-catalog-head__button_stack':
            provider.chosen === undefined && provider.stack.length > 0,
        }"
        data-testid="catalog-provider"
        @pick="(value) => emit('update:filters', pickProvider(fields, filters, value))"
      />
      <c-search-field
        class="c-catalog-head__search"
        :search="search"
        :placeholder="placeholder ?? w().common.search"
        @update:search="(text) => emit('update:search', text)"
        @submit="emit('submit')"
      />
      <c-icon-button
        ref="sortButton"
        :icon="sortIcon"
        :label="sortText"
        :pressed="sortOpen"
        aria-haspopup="menu"
        :aria-expanded="sortOpen"
        class="c-catalog-head__button"
        data-testid="catalog-sort"
        @click="sortOpen = !sortOpen"
      />
      <c-icon-button
        v-if="offered.length > 0"
        ref="filterButton"
        icon="filter"
        :label="w().web.shared.ui.filters"
        :badge="dotted"
        aria-haspopup="dialog"
        :aria-expanded="filterOpen"
        class="c-catalog-head__button"
        data-testid="catalog-filter"
        @click="filterOpen = !filterOpen"
      />
      <c-icon-button
        v-if="installed !== undefined"
        icon="installed-only"
        :label="installedText"
        :pressed="installed"
        class="c-catalog-head__button"
        data-testid="catalog-installed"
        @click="emit('update:installed', !installed)"
      />
      <c-icon-button
        v-if="action !== undefined"
        ref="actionButton"
        :icon="action.icon"
        :label="action.label"
        :reason="action.reason"
        :pressed="action.menu === undefined ? undefined : actionOpen"
        :aria-haspopup="action.menu === undefined ? undefined : 'menu'"
        :aria-expanded="action.menu === undefined ? undefined : actionOpen"
        class="c-catalog-head__button"
        data-testid="catalog-action"
        @click="onAction(action)"
      />
    </div>
    <div v-if="tags.length > 0" class="c-catalog-head__tags" data-testid="catalog-tags">
      <c-filter-tag
        v-for="tag in tags"
        :key="tag.field"
        :text="tag.text"
        :hint="tag.hint"
        :remove-label="w().web.shared.ui.catalogHead.removeTag(tag.text)"
        :data-testid="`catalog-tag-${tag.field}`"
        @remove="removeTag(tag)"
      />
      <button
        v-if="tags.length >= RESET_FROM"
        class="c-catalog-head__reset"
        type="button"
        data-testid="catalog-reset"
        @click="emit('update:filters', resetFilters(fields, filters))"
      >
        {{ w().web.shared.ui.catalogHead.reset }}
      </button>
    </div>
    <c-menu
      v-if="action?.menu !== undefined"
      v-model:open="actionOpen"
      mode="action"
      :anchor="actionAnchor"
      :entries="action.menu"
      align="end"
      @action="(value) => action?.pick?.(value)"
    />
    <c-menu
      v-model:open="sortOpen"
      :model-value="sort"
      :anchor="sortAnchor"
      :entries="sortEntries"
      align="end"
      @update:model-value="(value) => typeof value === 'string' && emit('update:sort', value)"
    />
    <c-filter-popover
      v-model:open="filterOpen"
      :anchor="anchor"
      :fields="offered"
      :filters="filters"
      :facets="facets"
      @update:filters="(next) => emit('update:filters', next)"
      @expand="(field) => emit('expand', field)"
    />
  </div>
</template>

<style lang="sass" scoped>
// the search across the whole row, the type select first and the buttons at its end: every control of the row is 36 px tall (40 on the phone, a finger's), so the row has one height
.c-catalog-head
  display: flex
  flex-direction: column
  gap: space(2)

// on the phone the row stays one line (the first card is not pushed down): the field takes what the buttons leave, every box 40 px tall
.c-catalog-head__row
  display: flex
  align-items: center
  gap: space(2)
  +row(control-md)
  +phone
    +row(control-lg)

// a row with a control of the catalog's own wraps on the phone, so the control takes a line of its own (its class sets `order` and the basis) and the search keeps its width
.c-catalog-head__row_tools
  +phone
    flex-wrap: wrap
    // the search takes what the buttons leave on its line, never a width of its own that pushes a button down
    .c-catalog-head__search
      flex-basis: 0
    // the control stands first and across the row, its chevron at its end, a finger tall like the buttons
    :slotted(.c-cell-select)
      order: -1
      flex: 1 0 100%
      justify-content: space-between

// the catalog's own control is a text control and the source button an icon one: a step apart (12 between a line's items), the icon group keeps its 8
.c-catalog-head__row_tools :slotted(.c-cell-select)
  margin-inline-end: space(1)
  +phone
    margin-inline-end: 0

// the search (`c-search-field`) takes the row's room; the row's height is the buttons'
.c-catalog-head__search
  flex: 1 1 auto
  height: row-h(control-md)

// the sort, the filter, the toggle and the catalog's own button are 40 px on the phone, the field's height
.c-catalog-head__row .c-catalog-head__button
  +phone
    width: size(control-lg)
    height: size(control-lg)

// the source's stack is as wide as its logos (the button's own rule), never narrower than a finger's 40 px
.c-catalog-head__row .c-catalog-head__button_stack
  +phone
    width: auto
    min-width: size(control-lg)

.c-catalog-head__tags
  display: flex
  flex-wrap: wrap
  gap: space(2)
  align-items: center

// «Скинути»: the row's last item, at its end, quiet
.c-catalog-head__reset
  height: size(chip)
  margin-left: auto
  padding: 0 space(2)
  border-radius: radius(sm)
  white-space: nowrap
  +text(label, 3)
  +transition(background-color, color)
  +hover-layer
  +can-hover
    &:hover
      +tone(1)
</style>
