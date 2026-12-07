<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { hasParams } from '../../../entities/frame/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';
import CPreviewParts from '../c-preview-parts/index.vue';
import CPreviewTitle from '../c-preview-title/index.vue';
import { compareInfoRows, frameCompareRows } from '../compare-rows.ts';

import type { InfoNames } from '../../../entities/frame/index.ts';
import type { CompareSide } from '../use-compare-sides.ts';
import type { Frame } from '@onart/contracts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/**
 * `<c-preview-compare :a :b :names-a :names-b :title-a :title-b @apply-params />` — the side panel of the comparison, also the
 * phone's info sheet: each column's head names its frame («A», «B» and the file name; the model is named in the parameters below) and holds its own «Застосувати параметри»
 * (`apply-params` with the side; none for a picture with no parameters); under them the frames' prompt and parameters as rows laid
 * side by side, A | B (`compareInfoRows`): a row where the two differ is bright, an equal one dim. A row a frame lacks reads «немає».
 * A column with its frame not yet loaded is empty. It only draws and reports. The A column's title is the dialog's label.
 */
const props = defineProps<{
  a: Frame | undefined;
  b: Frame | undefined;
  namesA: InfoNames;
  namesB: InfoNames;
  titleA: string;
  titleB: string;
}>();
const emit = defineEmits<{
  applyParams: [side: CompareSide];
}>();

const rows = computed(() =>
  compareInfoRows(
    props.a === undefined ? [] : frameCompareRows(props.a, props.namesA),
    props.b === undefined ? [] : frameCompareRows(props.b, props.namesB),
  ),
);

const columns = computed(() => [
  { side: 'a' as const, mark: 'A', frame: props.a, title: props.titleA },
  { side: 'b' as const, mark: 'B', frame: props.b, title: props.titleB },
]);
</script>

<template>
  <div class="c-preview-compare" data-testid="preview-compare">
    <header class="c-preview-compare__head">
      <div
        v-for="(column, index) in columns"
        :key="column.side"
        class="c-preview-compare__col"
        role="group"
        :aria-label="t().frameOf(column.mark)"
        :data-testid="`preview-compare-head-${column.side}`"
      >
        <span class="c-preview-compare__mark" aria-hidden="true">{{ column.mark }}</span>
        <c-preview-title
          class="c-preview-compare__name"
          :name="column.title"
          :copyable="false"
          :labelled="index === 0"
        />
        <c-icon-button
          v-if="column.frame !== undefined && hasParams(column.frame)"
          icon="params-apply"
          :label="t().applyParamsOf(column.mark)"
          :data-testid="`preview-apply-${column.side}`"
          @click="emit('applyParams', column.side)"
        />
      </div>
    </header>
    <dl class="c-preview-compare__rows" data-testid="preview-compare-rows">
      <div
        v-for="row in rows"
        :key="row.key"
        class="c-preview-compare__row"
        :class="{ 'c-preview-compare__row_differs': row.differs }"
        :data-testid="`preview-compare-row-${row.key}`"
        :data-differs="row.differs"
      >
        <dt class="c-preview-compare__key">{{ row.label }}</dt>
        <dd
          v-for="cell in [row.a, row.b]"
          :key="cell === row.a ? 'a' : 'b'"
          class="c-preview-compare__value"
          :class="{ 'c-preview-compare__value_stack': cell?.layout === 'stack' }"
        >
          <c-preview-parts v-if="cell" :row="cell" />
          <span v-else class="c-preview-compare__none">{{ t().none }}</span>
        </dd>
      </div>
    </dl>
  </div>
</template>

<style lang="sass" scoped>
.c-preview-compare
  display: flex
  flex-direction: column
  min-width: 0
  min-height: 0

// the two heads: one 52 px head in two halves, each with its mark, its file name and its own button
.c-preview-compare__head
  +panel-head
  gap: space(2)

.c-preview-compare__col
  display: flex
  flex: 1 1 0
  align-items: center
  gap: space(2)
  min-width: 0

.c-preview-compare__mark
  flex: none
  +text(label)

// the name keeps its tail (the seed or index that tells two frames of one project apart) when the column is narrow
.c-preview-compare__name
  flex: 1
  min-width: 0
  margin: 0
  +panel-title

// the parameters: the label above, then A | B in two equal columns; the grid's rows are the rows
.c-preview-compare__rows
  display: flex
  flex: 1
  flex-direction: column
  gap: space(3)
  min-height: 0
  margin: 0
  padding-block: space(3)
  padding-left: space(4)
  +scroll-gutter(space(4))
  overflow-y: auto
  overscroll-behavior: contain
  +custom-scroll

.c-preview-compare__row
  display: grid
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)
  column-gap: space(4)
  // an equal row is quiet, a row that differs is the one to read
  +tone(3)

.c-preview-compare__row_differs
  +tone(1)

.c-preview-compare__key
  grid-column: 1 / -1
  +text(label)

.c-preview-compare__value
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(1)
  min-width: 0
  margin: 0
  +text(value)
  color: inherit
  font-variant-numeric: tabular-nums
  overflow-wrap: anywhere

.c-preview-compare__value_stack
  flex-direction: column
  align-items: flex-start
  gap: 0

.c-preview-compare__none
  +tone(3)
</style>
