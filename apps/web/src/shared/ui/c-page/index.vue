<script setup lang="ts">
import { computed } from 'vue';

import CHubHead from '../c-hub-head/index.vue';
import { renderRows } from './page-spec.ts';
import { PageStack } from './page-stack.ts';

import type { PageHeadSpec, PageSpec } from './page-spec.ts';

/**
 * `<c-page :spec="spec" @back />` or `<c-page :head="head" @back><template #actions>…</template><c-page-row :cells="2">…</c-page-row></c-page>` — a page of rows
 * (a catalog's side pages, the sections' bodies): the ONE owner of its geometry, so no place invents spacing. The head (`c-hub-head`: ← «Назад» [Esc], the name, the
 * end of the row; `actions` is the one trailing button, `tabs` a second line under the head) and every row stand on the same side inset (16) and the
 * same trailing x; each row is 12 px above and below its content; one full-width hairline divides head and rows, and a group's rows (`PageStack`). A row is `c-page-row` (1 to
 * 3 cells, or a block, which the page insets), a group is `c-page-group`; anything else in the slot is a block that brings its own look and gets no hairline.
 * The insets reach the cells (`+cell`, `c-setting-row`) as custom properties (`+page-inset`), so a cell needs no padding of its own here. There is no slot for a state
 * in a corner: a state is the control's trailing icon with its tone and tooltip, or the head's action. The two forms (the `spec`, a pure view's data, and the
 * template with `head` and children) draw the same page. A page that stands as a block inside another page and follows its rows sets `lead`, so its first row has the
 * hairline too (the layer draws it; a block draws none of its own). Focus and the focus-stealing keys are the caller's.
 */
const props = defineProps<{
  /** The whole page as data; the slots then stay empty. */
  spec?: PageSpec | undefined;
  /** The head of a page written as a template (the `spec` has its own). */
  head?: PageHeadSpec | undefined;
  /** Something stands above the first row (a page that is a block of another page): its first row has a hairline above it too. */
  lead?: boolean | undefined;
}>();
const emit = defineEmits<{ back: [] }>();
defineSlots<{ default?: () => unknown; actions?: () => unknown; tabs?: () => unknown }>();

const headOf = computed(() => props.spec?.head ?? props.head);
// the vnodes of the spec's rows, made in the render so they follow the data
const rowsOf = (): ReturnType<typeof renderRows> | undefined =>
  props.spec === undefined ? undefined : renderRows(props.spec.rows);
</script>

<template>
  <section class="c-page">
    <template v-if="headOf !== undefined">
      <div class="c-page__line">
        <c-hub-head
          :test-prefix="headOf.testPrefix"
          :title="headOf.title"
          :url="headOf.url"
          :stats="headOf.stats"
          :provider="headOf.provider"
          :marks="headOf.marks"
          :phone="headOf.phone"
          @back="emit('back')"
        >
          <template #actions>
            <slot name="actions">
              <component
                :is="headOf.action.is"
                v-if="headOf.action !== undefined"
                v-bind="headOf.action.props"
                v-on="headOf.action.on ?? {}"
              />
            </slot>
          </template>
        </c-hub-head>
      </div>
      <div v-if="$slots.tabs || headOf.tabs !== undefined" class="c-page__line">
        <slot name="tabs">
          <component
            :is="headOf.tabs.is"
            v-if="headOf.tabs !== undefined"
            v-bind="headOf.tabs.props"
            v-on="headOf.tabs.on ?? {}"
          />
        </slot>
      </div>
    </template>
    <page-stack :lead="headOf !== undefined || lead === true" :nodes="rowsOf()"
      ><slot
    /></page-stack>
  </section>
</template>

<style lang="sass" scoped>
.c-page
  +page-inset
  display: flex
  flex-direction: column
  outline: none

// the head's lines stand on the rows' insets: ← and the fields' labels share a left edge, the action and the cells' trailing column a right one
.c-page__line
  +page-padding
</style>
