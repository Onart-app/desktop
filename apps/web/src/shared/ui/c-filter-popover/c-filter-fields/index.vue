<script setup lang="ts">
import { w } from '../../../i18n/index.ts';
import { chosenOf, wordOf } from '../../../lib/index.ts';
import CIcon from '../../icons/c-icon/index.vue';

import type { Filters } from '@onart/contracts';

import type { CatalogField } from '../../../lib/index.ts';

/**
 * `<c-filter-fields :fields :filters current="maker" @pick="id" />` — the left pane of `c-filter-popover`: the catalog's
 * fields as a still list of 32 px rows, each its name and, at the end, what it holds — the number of values a multi field has chosen, the
 * word of the option a single field stands at. The chosen field is lit (on the phone none is: the sheet shows the list, a press opens a
 * field and a chevron says so). The rows are the pane's focus stops (`data-row`, `data-field-row`); the popover moves the focus and
 * the chosen field with the arrows. The popover places it.
 */
const props = defineProps<{
  fields: readonly CatalogField[];
  filters: Filters;
  /** The id of the chosen field. */
  current: string;
  /** The phone's sheet: no field is lit, each row ends in a chevron. */
  phone: boolean;
}>();
const emit = defineEmits<{ pick: [id: string] }>();

/** What the end of a field's row says: how many values a multi field holds, the word of a single field's option. */
function note(field: CatalogField): string {
  const chosen = chosenOf(field, props.filters);
  if (field.kind === 'single') {
    return wordOf(field, chosen[0] ?? field.default);
  }
  return chosen.length > 0 ? String(chosen.length) : '';
}
</script>

<template>
  <ul
    class="c-filter-fields"
    :class="{ 'c-filter-fields_phone': phone }"
    role="listbox"
    :aria-label="w().web.shared.ui.filterPopover.fields"
    data-pane="fields"
    data-testid="filter-fields"
  >
    <li v-for="field in fields" :key="field.id" role="presentation">
      <button
        class="c-filter-fields__field"
        :class="{ 'c-filter-fields__field_current': field.id === current && !phone }"
        type="button"
        role="option"
        :aria-selected="field.id === current"
        :data-field-row="field.id"
        :data-popover-initial="field.id === current ? '' : undefined"
        data-row
        :data-testid="`filter-field-${field.id}`"
        @click="emit('pick', field.id)"
      >
        <span class="c-filter-fields__name">{{ field.label }}</span>
        <span class="c-filter-fields__note">{{ note(field) }}</span>
        <c-icon v-if="phone" class="c-filter-fields__chevron" name="chevron-right" />
      </button>
    </li>
  </ul>
</template>

<style lang="sass" scoped>
// a still list of 180 px beside the values (on the phone it is the whole sheet), ended by the pane's hairline
.c-filter-fields
  margin: 0
  padding: space(1)
  list-style: none
  +hairline(right)

.c-filter-fields_phone
  box-shadow: none

.c-filter-fields__field
  display: flex
  align-items: center
  gap: space(2)
  width: 100%
  height: size(menu-row)
  padding: 0 space(2)
  border-radius: radius(sm)
  text-align: left
  +text(label, 2)
  +transition(background-color, color)
  +hover-layer
  +can-hover
    &:hover
      +tone(1)
  &:focus-visible
    +focus-ring(true)

.c-filter-fields__field_current
  +control-fill
  +tone(1)

.c-filter-fields__name
  flex: 1 1 auto
  min-width: 0
  +truncate

// the number of chosen values, or the word of the select's option
.c-filter-fields__note
  flex: none
  +text(label, 3)
  +truncate

.c-filter-fields__chevron
  flex: none
  +tone(2, icon)
</style>
