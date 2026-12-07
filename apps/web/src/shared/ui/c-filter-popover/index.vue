<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, ref, watch } from 'vue';

import {
  facetRows,
  fold,
  hasCommandKey,
  isSpace,
  PHONE_QUERY,
  setFilter,
  toggleValue,
  useMediaQuery,
} from '../../lib/index.ts';
import CPopover from '../c-popover/index.vue';
import CFilterFields from './c-filter-fields/index.vue';
import CFilterValues from './c-filter-values/index.vue';
import { filterKeyAction } from './filter-keys.ts';
import { FILTER_PAGE, grownTo, pageOf } from './filter-pages.ts';

import type { Facet, Filters } from '@onart/contracts';

import type { CatalogField } from '../../lib/index.ts';
import type { FilterKeyAction, FilterPane } from './filter-keys.ts';
import type { FilterGrowth } from './filter-pages.ts';

/**
 * `<c-filter-popover v-model:open :anchor :fields :filters :facets @update:filters @expand />` — the dropdown of a catalog's filter,
 * built on `c-popover` (a floating layer under the filter button, 560 px, right
 * aligned). Two panes: the fields on the left (`c-filter-fields`), the chosen field's values on the right (`c-filter-values`: a checkbox
 * per value of a multi field, a radio per option of a single one, the word and the count at the end). A change applies at once
 * (`update:filters` with the new `Filters`; the caller refetches the list and the `facets`); there is no «Застосувати». A value with a
 * zero count stays, dimmed, while it is chosen and is not listed otherwise. A long multi field (its facet leaves values out) has its search field
 * from the first draw: the moment it is the current field, the popover asks for its whole list (`expand`: the caller answers with it in `facets`,
 * one field's list at a time, so a switch of field asks again), lists the commonest values meanwhile, and draws the whole list a page at a time as
 * it scrolls near its end (`filter-pages.ts`); the search narrows the whole list, then pages. On the phone the layer
 * is a bottom sheet: the fields as rows, and a field drills into its values with «Назад».

 * Keys (`filter-keys.ts`): ↑ ↓ move inside a pane (↓ past the last drawn value brings the next page, End all of them) (in the fields pane the chosen field follows the focus), ← → go between the panes (← is
 * «Назад» on the phone), Home / End jump to the ends, Space and Enter choose, Esc closes (typed search text goes first; on the phone, inside a field, it goes back
 * first). `inline` draws it in place (the showcase). The counts are the caller's: `facets` lists the fields it has answered for.
 */
const props = withDefaults(
  defineProps<{
    anchor?: HTMLElement | null;
    /** The catalog's fields, in the order the list shows them. */
    fields: readonly CatalogField[];
    filters: Filters;
    /** The counts of the fields, from the catalog's facets procedure; empty before they arrive. */
    facets?: readonly Facet[];
    /** The panel's accessible name. */
    label?: string | undefined;
    /** Draw it in place, open, without floating (the showcase). */
    inline?: boolean;
  }>(),
  { anchor: null, facets: () => [], label: undefined, inline: false },
);

const nameShown = computed(() => props.label ?? w().web.shared.ui.filters);
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{
  'update:filters': [filters: Filters];
  /** A long field became the current one: the caller answers with the whole list of its values in `facets`. */
  expand: [field: string];
}>();

const phone = useMediaQuery(PHONE_QUERY);
const root = ref<HTMLElement | null>(null);
const currentId = ref(props.fields[0]?.id ?? '');
/** The phone: a field is open, its values show instead of the fields. */
const drilled = ref(false);
/** The long fields seen since the popover opened: a field stays long once its whole list has arrived (its facet then leaves nothing out). */
const longIds = ref<ReadonlySet<string>>(new Set());
/** The field whose whole list was asked for last: the caller keeps one list, so another field asked since means asking again. */
const asked = ref<string | null>(null);
/** How many rows of the long field's list are drawn. */
const drawn = ref(FILTER_PAGE);
const query = ref('');

const current = computed(
  () => props.fields.find((field) => field.id === currentId.value) ?? props.fields[0],
);
const facet = computed(() => props.facets.find((one) => one.field === current.value?.id));
/** The facet leaves values out: the field is long and its whole list is wanted. */
const leavesOut = computed(() => current.value?.kind === 'multi' && (facet.value?.more ?? 0) > 0);
const searching = computed(
  () => leavesOut.value || (current.value !== undefined && longIds.value.has(current.value.id)),
);
/** The whole list is on its way: the facet still leaves values out. */
const loading = computed(() => searching.value && leavesOut.value);
/** The popover is in front of the user: open (or drawn in place), and on the phone inside a field. */
const viewing = computed(() => (open.value || props.inline) && (!phone.value || drilled.value));
/** The rows of the chosen field, narrowed by the search over the whole list. */
const narrowed = computed(() => {
  const all =
    current.value === undefined ? [] : facetRows(current.value, facet.value, props.filters);
  const text = fold(query.value.trim());
  return searching.value && text !== '' ? all.filter((row) => fold(row.word).includes(text)) : all;
});
const page = computed(() =>
  searching.value ? pageOf(narrowed.value, drawn.value) : { shown: narrowed.value, hidden: 0 },
);

watch(open, (isOpen) => {
  if (!isOpen) {
    drilled.value = false;
    longIds.value = new Set();
    asked.value = null;
    query.value = '';
    drawn.value = FILTER_PAGE;
  }
});
watch([currentId, query], () => {
  drawn.value = FILTER_PAGE;
});
watch(currentId, () => {
  query.value = '';
});
// a long field that becomes the current one asks for its whole list at once, the opening included
watch(
  [viewing, () => current.value?.id, leavesOut],
  () => {
    const field = current.value;
    if (!viewing.value || field === undefined || !leavesOut.value) {
      return;
    }
    longIds.value = new Set([...longIds.value, field.id]);
    if (asked.value !== field.id) {
      asked.value = field.id;
      emit('expand', field.id);
    }
  },
  { immediate: true },
);

/** The focus stops of a pane in order: the field rows, or the search field and the values. */
function rowsOf(pane: FilterPane): HTMLElement[] {
  return [...(root.value?.querySelectorAll<HTMLElement>(`[data-pane="${pane}"] [data-row]`) ?? [])];
}

function focusFieldRow(): void {
  root.value
    ?.querySelector<HTMLElement>(`[data-field-row="${current.value?.id ?? ''}"]`)
    ?.focus({ preventScroll: true });
}

/** The values pane's first stop: its search field on a PC; on the phone the first value, so the keyboard does not rise by itself. */
function focusFirstValue(): void {
  rowsOf('values')
    .find((row) => !phone.value || !row.hasAttribute('data-search'))
    ?.focus({ preventScroll: true });
}

function pickField(id: string): void {
  currentId.value = id;
  drilled.value = phone.value;
  void nextTick(focusFirstValue);
}

function choose(value: string): void {
  const field = current.value;
  if (field === undefined) {
    return;
  }
  emit(
    'update:filters',
    field.kind === 'multi'
      ? toggleValue(props.fields, props.filters, field.id, value)
      : setFilter(props.fields, props.filters, field.id, value),
  );
}

function back(): void {
  drilled.value = false;
  void nextTick(focusFieldRow);
}

/** Moves the focus along a pane by `by` rows (the ends when `by` is ±Infinity); the chosen field follows it in the fields pane. */
async function move(
  pane: FilterPane,
  target: HTMLElement,
  by: number,
  draw?: FilterGrowth,
): Promise<void> {
  if (draw !== undefined) {
    // the values behind the last drawn row join first, so the focus has a row to land on
    drawn.value = grownTo(drawn.value, narrowed.value.length, draw);
    await nextTick();
  }
  const list = rowsOf(pane);
  const next = list[Math.min(Math.max(list.indexOf(target) + by, 0), list.length - 1)];
  next?.focus({ preventScroll: true });
  const id = next?.dataset.fieldRow;
  if (pane === 'fields' && id !== undefined && !phone.value) {
    currentId.value = id;
  }
}

/** The pane a key was heard in; null when it is not heard in a pane (or a modifier is held): then it is not the popover's. */
function paneOf(event: KeyboardEvent): FilterPane | null {
  const pane =
    event.target instanceof HTMLElement
      ? event.target.closest<HTMLElement>('[data-pane]')?.dataset.pane
      : undefined;
  return !hasCommandKey(event) && (pane === 'fields' || pane === 'values') ? pane : null;
}

/** Does what the key table said, on the row the key was heard at. */
function run(
  action: FilterKeyAction,
  pane: FilterPane,
  target: HTMLElement,
  event: KeyboardEvent,
): void {
  switch (action.kind) {
    case 'move':
      void move(pane, target, action.by, action.draw);
      break;
    case 'to-values':
      focusFirstValue();
      break;
    case 'to-fields':
      focusFieldRow();
      break;
    case 'back':
      // inside a field the phone's Esc is «Назад», not «закрити»
      event.stopPropagation();
      back();
      break;
    case 'clear-search':
      // the draft goes first; the popover closes on the next Esc
      event.stopPropagation();
      query.value = '';
      break;
    case 'press':
      // one press, one choice: the key acts here, and the click the browser would add is dropped
      if (!event.repeat) {
        target.click();
      }
      break;
  }
}

function onKeydown(event: KeyboardEvent): void {
  const pane = paneOf(event);
  const target = event.target;
  if (pane === null || !(target instanceof HTMLElement)) {
    return;
  }
  const action = filterKeyAction({
    key: event.key,
    pane,
    typing: target instanceof HTMLInputElement,
    hasText: target instanceof HTMLInputElement && target.value !== '',
    phone: phone.value,
    drilled: drilled.value,
    onRow: target.matches('button[data-row]'),
    undrawn: pane === 'values' && page.value.hidden > 0,
    onLast: pane === 'values' && target === rowsOf('values').at(-1),
  });
  if (action !== null) {
    event.preventDefault();
    run(action, pane, target, event);
  }
}

/** A Space on a row would click it again on release in some browsers: its keydown already acted. */
function onKeyup(event: KeyboardEvent): void {
  if (isSpace(event) && event.target instanceof HTMLButtonElement) {
    event.preventDefault();
  }
}
</script>

<template>
  <c-popover
    v-model:open="open"
    :anchor="anchor"
    :label="nameShown"
    :width="560"
    align="end"
    :inline="inline"
  >
    <div
      ref="root"
      class="c-filter-popover"
      :class="{ 'c-filter-popover_phone': phone }"
      @keydown="onKeydown"
      @keyup="onKeyup"
    >
      <c-filter-fields
        v-if="!phone || !drilled"
        :fields="fields"
        :filters="filters"
        :current="current?.id ?? ''"
        :phone="phone"
        @pick="pickField"
      />
      <c-filter-values
        v-if="current !== undefined && (!phone || drilled)"
        v-model:query="query"
        :field="current"
        :rows="page.shown"
        :searching="searching"
        :loading="loading"
        :has-more="page.hidden > 0"
        :phone="phone"
        @choose="choose"
        @near-end="drawn = grownTo(drawn, narrowed.length, 'page')"
        @back="back"
      />
    </div>
  </c-popover>
</template>

<style lang="sass" scoped>
// two panes: the fields (a still list of 180 px) and the chosen field's values; the popover scrolls as a whole when it is too tall
.c-filter-popover
  display: grid
  grid-template-columns: size(filter-fields-w) minmax(0, 1fr)
  min-height: 0

// the phone shows one pane at a time: the fields, or one field's values
.c-filter-popover_phone
  grid-template-columns: minmax(0, 1fr)
</style>
