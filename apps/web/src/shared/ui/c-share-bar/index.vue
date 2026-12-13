<script setup lang="ts">
import { ref } from 'vue';

import CSegments from '../c-segments/index.vue';
import CTooltip from '../c-tooltip/index.vue';

/** One stretch of the bar and, when it has a `word`, its item in the legend. */
export interface SharePart {
  /** What it is: `onart`, `read-only`, `other` or `free` take their tones; the bar paints nothing else. */
  kind: string;
  /** Its share of the whole, any scale. */
  share: number;
  /** The legend's word; a part with none (a lighter shade of another) has no item. */
  word?: string | undefined;
  /** The size written after the word. */
  size?: string | undefined;
  /** The item is a plain remark (no swatch, no size): a figure that is not told yet. */
  plain?: boolean | undefined;
  /** The item's tooltip. */
  tip?: string | undefined;
  /** The item's test id. */
  testid?: string | undefined;
}

/**
 * `<c-share-bar :parts lead />` — a whole in parts: a bar whose stretches divide it in proportion to their shares (Onart the full ink, its
 * read-only part a lighter shade, the other programs or files the quiet step, the free rest the empty track) and under it a legend line, one
 * item a part with a `word` (swatch, word, size) split by thin hairlines; the phone wraps the items on a gap with no hairline. `lead` is
 * the legend's first item with no swatch (a drive's letter). `track` false draws no bar (a whole that gave no size). The parent places it.
 */
withDefaults(
  defineProps<{
    /** The stretches left to right. */
    parts: readonly SharePart[];
    /** The legend's first item, no swatch. */
    lead?: string | undefined;
    /** Draw the bar (a whole with no size has only its legend). */
    track?: boolean;
  }>(),
  { lead: undefined, track: true },
);

/** A legend item's text: its word and, unless it is a plain remark, its size. */
const itemText = (part: SharePart): string =>
  part.plain === true || part.size === undefined
    ? (part.word ?? '')
    : `${part.word ?? ''} ${part.size}`;

const items = ref<(HTMLElement | null)[]>([]);
const hold = (index: number, element: unknown): void => {
  items.value[index] = element instanceof HTMLElement ? element : null;
};
</script>

<template>
  <div class="c-share-bar">
    <span v-if="track" class="c-share-bar__track" role="img" aria-hidden="true">
      <c-segments class="c-share-bar__fill" :parts="parts" />
    </span>
    <ul class="c-share-bar__legend" role="list">
      <li v-if="lead !== undefined" class="c-share-bar__item c-share-bar__item_lead">{{ lead }}</li>
      <template v-for="(part, index) in parts" :key="part.kind">
        <li
          v-if="part.word !== undefined"
          :ref="(element) => hold(index, element)"
          class="c-share-bar__item"
          :data-testid="part.testid"
        >
          <i
            v-if="part.plain !== true"
            class="c-share-bar__swatch"
            :class="`c-share-bar__swatch_${part.kind}`"
          />
          {{ itemText(part) }}
          <c-tooltip
            v-if="part.tip !== undefined"
            :target="items[index] ?? null"
            :text="part.tip"
          />
        </li>
      </template>
    </ul>
  </div>
</template>

<style lang="sass" scoped>
.c-share-bar
  display: flex
  flex-direction: column
  // the track stands a step under its own legend, which keeps the two bars (the parent's gap) parted from each other
  gap: space(1)

.c-share-bar__track
  display: block
  height: space(3)
  padding: space(.5)
  border-radius: radius(xs)
  +track

.c-share-bar__fill
  height: 100%
  overflow: hidden
  border-radius: radius(xs)

// Onart wears the full ink (the accent), its read-only part a lighter shade, the others a grey; the free rest is the empty track.
// The tones are the kinds' own steps, so the bars of the app agree
.c-share-bar__fill :deep([data-kind='onart']),
.c-share-bar__fill :deep([data-kind='read-only']),
.c-share-bar__fill :deep([data-kind='other'])
  background: text-ink(1)

.c-share-bar__fill :deep([data-kind='onart'])
  opacity: kind-tone(diffusion)

.c-share-bar__fill :deep([data-kind='read-only'])
  opacity: kind-tone(helper)

.c-share-bar__fill :deep([data-kind='other'])
  opacity: kind-tone(cache)

.c-share-bar__legend
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(1) 0
  margin: 0
  padding: 0
  list-style: none
  +text(hint, 2)
  +phone(column-gap, space(4))

.c-share-bar__item
  display: inline-flex
  align-items: center
  gap: space(2)
  min-width: 0
  white-space: nowrap

// the thin line inside a line of text, in place of «·»
.c-share-bar__item:not(:first-child)
  margin-left: space(3)
  padding-left: space(3)
  +hairline(left)
  // the line shows no hairline that could wrap to the start of a row: on the phone the items part by their gap
  +phone(margin-left, 0)
  +phone(padding-left, 0)
  +phone(box-shadow, none)

.c-share-bar__item_lead
  +text(label)

.c-share-bar__swatch
  display: block
  flex: none
  width: space(2)
  height: space(2)
  border-radius: radius(xs)

.c-share-bar__swatch_onart
  +share-swatch(onart)

.c-share-bar__swatch_other
  +share-swatch(other)

// the free swatch is the track's own outline: an empty box
.c-share-bar__swatch_free
  +share-swatch(free)
</style>
