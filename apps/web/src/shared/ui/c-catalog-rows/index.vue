<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed } from 'vue';

import CButton from '../c-button/index.vue';
import CCatalogCard from '../c-catalog-card/index.vue';
import CDivider from '../c-divider/index.vue';
import CHubList from '../c-hub-list/index.vue';
import CHubStatus from '../c-hub-status/index.vue';

import type { HubListState, PressPoint } from '../../lib/index.ts';
import type { IconName } from '../icons/registry.ts';
import type { CatalogRow } from './catalog-row.ts';

/**
 * `<c-catalog-rows test-prefix="lora" :rows :list="state" :status :refusal :none="{ icon: 'lora', text: 'LoRA немає' }" @open @download @cancel @menu @more @retry />` — the body of a
 * catalog on the one head («Моделі зображень», «LoRA», «Асистент»): the hairline that closes the head, the status line (`c-hub-status`: how fresh the list is, and
 * after a refused download the reason) and one `c-catalog-card` per row the entity decided (`CatalogRow`) in the shared list body
 * (`c-hub-list`: the wait, the empty states, the end marker that asks for the next page), flush between hairlines; the `after` slot stands under the rows or the empty state (the «Асистент» wide-search offer). With `offer-all` the empty state ends with «Показати всі» (`showAll`: the pane clears the cuts). `thumb-icon` is the placeholder of a missing picture. A press on the slot says `download` or `cancel` with the row's `id`; a row with `menu` asks for its context menu (`menu` with the id, the point and whether it was a touch).
 * A row with `section` (a catalog that lists several kinds: «Допоміжні моделі») gets a head over the first row of each run of rows that share it.
 * Nothing here knows a model or a repo: the widget gives the rows, the studio sorts, filters and pages them.
 */
const props = withDefaults(
  defineProps<{
    testPrefix: string;
    rows: readonly CatalogRow[];
    list: HubListState;
    /** The status line's parts («133 LoRA», «оновлено о 14:20»); the line keeps its height with none. */
    status?: readonly string[];
    /** The status line is a failure (a helper that did not start): the secondary tone and `role="alert"`. */
    alert?: boolean;
    /** Which of the status parts the failure is; the whole line when absent. */
    alertParts?: { from: number; count: number } | undefined;
    /** The one button at the status line's end that mends the state it reports (`c-hub-status`'s `action`); none at rest. */
    statusAction?: { icon: IconName; label: string; reason?: string | undefined } | null;
    /** The last refusal of a download, as one fact line; null at rest. */
    refusal?: string | null;
    /** The catalog's own empty state: its icon and words. */
    none: { icon: IconName; text: string };
    thumbIcon?: IconName;
    /** The empty state ends with «Показати всі» (`showAll`): the user's cuts left nothing, or the catalog's own words are for a cut the button clears. */
    offerAll?: boolean;
    /** The row a context menu is open for, kept lit; null at rest. */
    menuId?: string | null;
  }>(),
  {
    thumbIcon: 'lora',
    status: () => [],
    alert: false,
    statusAction: null,
    refusal: null,
    offerAll: false,
    menuId: null,
  },
);
const emit = defineEmits<{
  statusAction: [];
  showAll: [];
  open: [id: string];
  download: [id: string];
  cancel: [id: string];
  menu: [id: string, point: PressPoint, byTouch: boolean];
  more: [];
  retry: [];
}>();
defineSlots<{ empty?: () => unknown; after?: () => unknown }>();

/** Whether the row at each place opens a run of rows of one section: it gets the section's head. */
const headed = computed(() =>
  props.rows.map(
    (row, at) => row.section !== undefined && row.section !== props.rows[at - 1]?.section,
  ),
);
</script>

<template>
  <c-divider />
  <c-hub-status
    :test-prefix="testPrefix"
    :parts="status"
    :refusal="refusal"
    :alert="alert"
    :alert-parts="alertParts"
    :action="statusAction"
    @action="emit('statusAction')"
  />
  <c-hub-list
    :test-prefix="testPrefix"
    v-bind="list"
    :count="rows.length"
    :none="none"
    @more="emit('more')"
    @retry="emit('retry')"
  >
    <template v-for="(row, at) in rows" :key="row.id">
      <li v-if="headed[at]" class="c-catalog-rows__head" :data-testid="`${testPrefix}-section`">
        {{ row.section }}
      </li>
      <c-catalog-card
        :test-prefix="testPrefix"
        :id="row.id"
        :name="row.name"
        :title="row.title"
        :stats="row.stats"
        :provider="row.provider"
        :marks="row.marks"
        :facts="row.facts"
        :word="row.word"
        :hint="row.hint"
        :size="row.size"
        :action="row.action"
        :label="row.label"
        :refused="row.refused"
        :locked="row.locked"
        :thumb="row.thumb"
        :owner-thumb="row.ownerThumb"
        :thumb-icon="row.thumbIcon ?? thumbIcon"
        :menu="row.menu === true"
        :menu-open="menuId === row.id"
        :closed="row.closed === true"
        @menu="(id, point, byTouch) => emit('menu', id, point, byTouch)"
        @open="(id) => emit('open', id)"
        @download="(id) => emit('download', id)"
        @cancel="(id) => emit('cancel', id)"
      />
    </template>
    <template #empty>
      <c-button
        v-if="offerAll"
        class="c-catalog-rows__show-all"
        compact
        quiet
        :data-testid="`${testPrefix}-show-all`"
        @click="emit('showAll')"
        >{{ w().common.showAll }}</c-button
      >
      <slot name="empty" />
    </template>
    <template #after><slot name="after" /></template>
  </c-hub-list>
</template>

<style lang="sass" scoped>
// the phone: the empty state's one button is a 48 px target (the compact button keeps its 32 px on the PC)
.c-catalog-rows__show-all.c-button_compact
  +phone(height, size(touch-target))

// a section head (a kind of the catalog) over the first row of its run: the tertiary label in the card's gutter, flush between the hairlines
.c-catalog-rows__head
  padding: space(4) space(4) space(1)
  list-style: none
  +text(label, 3)
</style>
