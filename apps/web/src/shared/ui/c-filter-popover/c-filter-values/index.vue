<script setup lang="ts">
import { w } from '../../../i18n/index.ts';
import { ref, watch } from 'vue';

import { groupDigits, useEndReached } from '../../../lib/index.ts';
import CIconButton from '../../c-icon-button/index.vue';
import CIcon from '../../icons/c-icon/index.vue';

import type { CatalogField, FacetRow } from '../../../lib/index.ts';

/**
 * `<c-filter-values :field :rows :searching :loading :has-more v-model:query :phone @choose @near-end @back />` — the right pane of `c-filter-popover`
 * one field's values as the menus' pick list (a check slot, no checkboxes and no radios — the check stands in the slot of the chosen
 * value of a multi field or the chosen option of a single one, the slot stays empty otherwise), each with its word
 * and at the end its count in tabular figures (a zero count dimmed; none before the counts arrive). A long field (`searching`) has a search
 * field above the rows from the first draw and a list of one fixed height, so the pane keeps its size while values join; `rows` are the ones
 * drawn so far, `has-more` says more wait behind them and `near-end` asks for the next page when the list scrolls near its end. While the whole
 * list is still on its way (`loading`) a quiet row ends it. On the phone the pane has «Назад» and the field's name above the list. The rows and
 * the search field are the pane's focus stops (`data-row`). The popover places it and narrows `rows` by the typed `query`.
 */
const props = defineProps<{
  field: CatalogField;
  /** The rows to draw: narrowed by the search, and cut to the drawn pages. */
  rows: readonly FacetRow[];
  /** A long field: the search field stands above the rows and the list keeps one height. */
  searching: boolean;
  /** The whole list of the field is on its way: a quiet row ends the list. */
  loading: boolean;
  /** More values wait behind the drawn rows. */
  hasMore: boolean;
  /** The phone's sheet: «Назад» and the field's name stand above the rows. */
  phone: boolean;
}>();
const query = defineModel<string>('query', { default: '' });
const emit = defineEmits<{
  /** A value was pressed: the caller toggles it (multi) or sets it (single). */
  choose: [value: string];
  /** The list scrolled near its end while more values wait: draw the next page. */
  'near-end': [];
  back: [];
}>();

const list = ref<HTMLElement | null>(null);
const end = ref<HTMLElement | null>(null);
useEndReached(
  end,
  () => [props.rows.length, props.hasMore],
  () => {
    if (props.hasMore) {
      emit('near-end');
    }
  },
);
// another field or another search starts at the top of its list
watch([() => props.field.id, query], () => {
  list.value?.scrollTo({ top: 0 });
});
</script>

<template>
  <div class="c-filter-values" data-pane="values" :data-testid="`filter-values-${field.id}`">
    <div v-if="phone" class="c-filter-values__back">
      <c-icon-button
        icon="back"
        :label="w().web.shared.ui.back"
        data-testid="filter-back"
        @click="emit('back')"
      />
      <span class="c-filter-values__back-title">{{ field.label }}</span>
    </div>
    <label v-if="searching" class="c-filter-values__search">
      <c-icon class="c-filter-values__search-icon" name="search" />
      <input
        v-model="query"
        class="c-filter-values__search-input"
        type="text"
        :placeholder="w().web.shared.ui.filterPopover.search(field.label)"
        :aria-label="w().web.shared.ui.filterPopover.search(field.label)"
        data-row
        data-search
        data-testid="filter-search"
      />
    </label>
    <ul
      ref="list"
      class="c-filter-values__list"
      :class="{ 'c-filter-values__list_long': searching }"
      :role="field.kind === 'multi' ? 'group' : 'radiogroup'"
      :aria-label="field.label"
    >
      <li v-for="row in rows" :key="row.value" role="presentation">
        <button
          class="c-filter-values__value"
          :class="{ 'c-filter-values__value_dim': row.count === 0 }"
          type="button"
          :role="field.kind === 'multi' ? 'checkbox' : 'radio'"
          :aria-checked="row.chosen"
          :data-value-row="row.value"
          data-row
          :data-testid="`filter-value-${row.value}`"
          @click="emit('choose', row.value)"
        >
          <span class="c-filter-values__slot" aria-hidden="true">
            <c-icon v-if="row.chosen" name="check" />
          </span>
          <span class="c-filter-values__word">{{ row.word }}</span>
          <span v-if="row.count !== null" class="c-filter-values__count">{{
            groupDigits(row.count)
          }}</span>
        </button>
      </li>
      <li v-if="hasMore" ref="end" class="c-filter-values__end" role="presentation"></li>
      <li
        v-if="loading"
        class="c-filter-values__wait"
        role="status"
        data-testid="filter-values-wait"
      >
        {{ w().web.entities.memory.view.loading }}
      </li>
    </ul>
  </div>
</template>

<style lang="sass" scoped>
.c-filter-values
  display: flex
  flex-direction: column
  min-width: 0
  padding: space(1)

.c-filter-values__back
  display: flex
  align-items: center
  gap: space(2)
  padding-bottom: space(1)

.c-filter-values__back-title
  +text(value)

// the search over a whole list (authors run to thousands): a plain field with no fill, level with the rows' check slot and words
.c-filter-values__search
  display: flex
  align-items: center
  gap: space(2)
  height: size(menu-row)
  padding: 0 space(2)

.c-filter-values__search-icon
  flex: none
  +tone(2, icon)

.c-filter-values__search-input
  flex: 1 1 auto
  +field(label)
  padding: 0

.c-filter-values__list
  margin: 0
  padding: 0
  list-style: none
  max-height: size(filter-values-h)
  overflow-y: auto
  +custom-scroll

// a long field keeps one height whatever the search leaves, so the pane does not jump as values join
.c-filter-values__list_long
  height: size(filter-values-h)

.c-filter-values__value
  display: flex
  align-items: center
  gap: space(2)
  width: 100%
  height: size(menu-row)
  padding: 0 space(2)
  border-radius: radius(sm)
  text-align: left
  +text(label, 1)
  +transition(background-color)
  +hover-layer
  &:focus-visible
    +focus-ring(true)

// a value nothing matches: dimmed, and listed only because it is chosen (or because a single field lists every option)
.c-filter-values__value_dim
  +tone(3)

// the menu's check slot: always there, so the words line up whether or not a value is chosen
.c-filter-values__slot
  display: inline-flex
  flex: none
  width: size(icon)
  height: size(icon)
  +tone(2, icon)

.c-filter-values__value[aria-checked='true'] .c-filter-values__slot
  +tone(1, icon)

.c-filter-values__word
  flex: 1 1 auto
  min-width: 0
  +truncate

.c-filter-values__count
  flex: none
  font-variant-numeric: tabular-nums
  +text(label, 3)

// the marker the observer watches, below the last drawn row
.c-filter-values__end
  height: size(hairline)

// the quiet line that ends a list whose rest is still on its way
.c-filter-values__wait
  display: flex
  align-items: center
  height: size(menu-row)
  padding: 0 space(2)
  +text(label, 3)
</style>
