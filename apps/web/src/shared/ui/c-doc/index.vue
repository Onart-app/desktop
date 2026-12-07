<script setup lang="ts">
import type { DocBlock } from '@onart/contracts';

import CDocImage from '../c-doc-image/index.vue';
import CDocLine from '../c-doc-line/index.vue';

/**
 * `<c-doc :blocks="document" />` — a description as its source wrote it, drawn from the normalized document (`Doc` of contracts) in the studio's own type:
 * headings (four levels), paragraphs, nested lists, tables, pictures, code and quotes. It draws only what the document holds (no markup of a source,
 * no colour or style of its own), so nothing from a source can run. A table wider than the page scrolls sideways inside its own box and the page does
 * not move; a picture never passes the page's width. Blocks stand a step apart; the first and the last place nothing outside.
 */
defineOptions({ name: 'CDoc' });
defineProps<{ blocks: readonly DocBlock[] }>();
</script>

<template>
  <div class="c-doc">
    <template v-for="(block, index) in blocks" :key="index">
      <h4
        v-if="block.t === 'heading'"
        class="c-doc__heading"
        :class="`c-doc__heading_${String(block.level)}`"
      >
        <c-doc-line :line="block.children" />
      </h4>
      <p v-else-if="block.t === 'p'" class="c-doc__p"><c-doc-line :line="block.children" /></p>
      <component
        :is="block.ordered ? 'ol' : 'ul'"
        v-else-if="block.t === 'list'"
        class="c-doc__list"
        :class="{ 'c-doc__list_ordered': block.ordered }"
      >
        <li v-for="(item, at) in block.items" :key="at" class="c-doc__item">
          <c-doc :blocks="item" />
        </li>
      </component>
      <div v-else-if="block.t === 'table'" class="c-doc__scroll">
        <table class="c-doc__table">
          <tbody>
            <tr v-for="(row, at) in block.rows" :key="at">
              <component
                :is="cell.head === true ? 'th' : 'td'"
                v-for="(cell, column) in row"
                :key="column"
                class="c-doc__cell"
                :class="{
                  'c-doc__cell_head': cell.head === true,
                  'c-doc__cell_group': cell.span !== undefined,
                }"
                :colspan="cell.span"
              >
                <c-doc-line :line="cell.children" />
              </component>
            </tr>
          </tbody>
        </table>
      </div>
      <c-doc-image v-else-if="block.t === 'image'" block :thumb="block.thumb" :alt="block.alt" />
      <pre v-else-if="block.t === 'code'" class="c-doc__code"><code>{{ block.text }}</code></pre>
      <blockquote v-else-if="block.t === 'quote'" class="c-doc__quote">
        <c-doc :blocks="block.children" />
      </blockquote>
      <hr v-else class="c-doc__rule" />
    </template>
  </div>
</template>

<style lang="sass" scoped>
// blocks stand a step (8 px) apart; a nested document (a list item, a quote) is the same column
.c-doc
  display: flex
  flex-direction: column
  align-items: flex-start
  gap: space(2)
  min-width: 0
  max-width: 100%
  +text(body)

// headings take the studio's own scale: 1 the title, 2 the value, 3 the body in semibold, 4 a label
.c-doc__heading
  margin: space(2) 0 0
  overflow-wrap: anywhere

.c-doc__heading_1
  +text(title)

.c-doc__heading_2
  +text(value)

.c-doc__heading_3
  +text(body, 1)
  font-weight: fw(semibold)

.c-doc__heading_4
  +text(label, 1)
  font-weight: fw(semibold)

.c-doc__p
  margin: 0
  overflow-wrap: anywhere

// a list keeps the left edge of the text, its marks hanging 16 px in; items are tight (4 px)
.c-doc__list
  display: flex
  flex-direction: column
  gap: space(1)
  margin: 0
  padding-inline-start: space(4)
  list-style: disc
  max-width: 100%

.c-doc__list_ordered
  list-style: decimal

.c-doc__item
  min-width: 0
  overflow-wrap: anywhere
  &::marker
    +tone(3)

// a wide table scrolls inside its own box (the one sideways scroll the page allows): a cell keeps 96 px so a column never squeezes into
// broken words, and its rows are the hairlines of the settings' rows
.c-doc__scroll
  max-width: 100%
  overflow-x: auto

.c-doc__table
  border-collapse: collapse
  font-variant-numeric: tabular-nums

.c-doc__cell
  padding: space(2) space(3)
  text-align: start
  vertical-align: top
  +text(label, 1)
  +hairline
  &:first-child
    padding-inline-start: 0

.c-doc__cell_head
  font-weight: fw(semibold)
  white-space: nowrap

// a group row's cell (a cell that spans the columns) is a small heading
.c-doc__cell_group
  padding-top: space(3)
  font-weight: fw(semibold)
  +tone(1)

.c-doc__code
  margin: 0
  padding: 0
  max-width: 100%
  overflow-x: auto
  +code
  white-space: pre

.c-doc__quote
  margin: 0
  padding-inline-start: space(3)
  max-width: 100%
  +hairline(left)
  +tone(2)

.c-doc__rule
  align-self: stretch
  margin: space(2) 0
  +divider-horizontal
</style>
