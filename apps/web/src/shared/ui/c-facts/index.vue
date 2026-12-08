<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import CDivider from '../c-divider/index.vue';

/**
 * `<c-facts :parts="['7,2 з 16,1GB', '≈ 12m']" />` — a line of short facts split by thin vertical hairlines
 * (never «·» dots): the meta line of a settings section, its refusals and results. The parent sets the
 * tone, the size and the placement. When the line is too long only its longest part (a path) gives way, cut with an
 * ellipsis; the short facts around it stay whole. With `wrap` a separator stays with the part after it and is hidden where that part starts a line (no hairline ends or starts a line). `wrap` is for facts that are all words (no path): a line that is too
 * long goes on to the next line instead of cutting a word. `keep` makes the last parts one unbreakable group (a line then never ends with the licence alone). `marks` is how many parts are marks of the thing («Правка», «18+» of a
 * LoRA), the leading ones unless `marksFrom` says where they start: they read in the secondary tone, the rest stay as the parent set them. `fit` is for a line that must stay ONE line in a narrow
 * column (a list row's facts): it wraps as `wrap` does and shows only the first line, so a part that does not fit is left out whole
 * (with its hairline) instead of being cut mid-word, and a single part wider than the column ends in an ellipsis (with `whole`, it is left out instead).
 */
const props = withDefaults(
  defineProps<{
    parts: readonly string[];
    /** Wrap to the next line instead of cutting the longest part. */
    wrap?: boolean;
    /** One line only: the parts that do not fit are left out whole, a single long part gets an ellipsis (implies `wrap`). */
    fit?: boolean;
    /** How many parts are marks: the secondary tone. */
    marks?: number;
    /** Where the marks start (the index of the first one); the leading parts by default. */
    marksFrom?: number;
    /** With `wrap`: how many trailing parts stay on one line together (the last fact never stands alone on a line). */
    keep?: number;
    /** With `fit`: a part wider than the column is left out whole instead of ending in an ellipsis (a half-word mark reads as a fault). */
    whole?: boolean;
  }>(),
  { wrap: false, fit: false, marks: 0, marksFrom: 0, keep: 0, whole: false },
);

/** The parts in the order they stand; with `wrap` and `keep` the last `keep` of them are one unbreakable group. */
const groups = computed(() => {
  const entries = props.parts.map((part, index) => ({
    part,
    index,
    marked: index >= props.marksFrom && index < props.marksFrom + props.marks,
  }));
  const size = props.wrap && !props.fit ? Math.min(props.keep, entries.length) : 0;
  if (size < 2) {
    return entries.map((entry) => ({ key: entry.index, together: false, entries: [entry] }));
  }
  const split = entries.length - size;
  return [
    ...entries
      .slice(0, split)
      .map((entry) => ({ key: entry.index, together: false, entries: [entry] })),
    { key: split, together: true, entries: entries.slice(split) },
  ];
});

/** The index of the longest part: the one that shrinks. */
const fluid = computed(() =>
  props.parts.reduce(
    (best, part, index) => (part.length > (props.parts[best]?.length ?? 0) ? index : best),
    0,
  ),
);

const wrapped = computed(() => props.wrap || props.fit);
const root = ref<HTMLElement | null>(null);
let observer: ResizeObserver | undefined;

/**
 * Wrapped facts: an item that starts a line hides its hairline (it would hang at the start) and moves left by the
 * hairline's width and the gap, so the text keeps the line's edge; a negative right margin of the same size takes the
 * hidden hairline's room off the line, so the next separator is not left standing 17 px away. Lines are measured with
 * both cleared, so the pull never changes where a line breaks.
 */
function markLineStarts(): void {
  const items = [...(root.value?.querySelectorAll<HTMLElement>('.c-facts__item') ?? [])];
  // measure on the plain layout: the pull-back of the last pass would move an item between lines
  for (const item of items) {
    item.style.left = '';
    item.style.marginRight = '';
  }
  const starts = items.map(
    (item, index) => index > 0 && item.offsetTop !== items[index - 1]?.offsetTop,
  );
  items.forEach((item, index) => {
    const start = starts[index] === true;
    const hairline = item.querySelector<HTMLElement>('.c-facts__rule');
    const shift = (hairline?.offsetWidth ?? 0) + gapOf(item);
    item.toggleAttribute('data-line-start', start);
    // the text moves left by the hidden hairline's width and gap, and the item gives that room back to the next one,
    // so the next hairline stands one gap from this text, as on any other line
    item.style.left = start ? `-${String(shift)}px` : '';
    item.style.marginRight = start ? `-${String(shift)}px` : '';
    if (props.whole && props.fit) {
      const part = item.querySelector<HTMLElement>('[data-part]');
      item.style.visibility = part !== null && part.scrollWidth > part.clientWidth ? 'hidden' : '';
    }
  });
}

const gapOf = (item: HTMLElement): number =>
  Number.parseFloat(getComputedStyle(item).columnGap) || 0;

onMounted(() => {
  if (wrapped.value && typeof ResizeObserver !== 'undefined' && root.value !== null) {
    observer = new ResizeObserver(markLineStarts);
    observer.observe(root.value);
    markLineStarts();
  }
});
watch(
  () => props.parts,
  () => {
    void nextTick(markLineStarts);
  },
);
onBeforeUnmount(() => {
  observer?.disconnect();
});
</script>

<template>
  <span ref="root" class="c-facts" :class="{ 'c-facts_wrap': wrapped, 'c-facts_fit': fit }">
    <span
      v-for="group in groups"
      :key="group.key"
      class="c-facts__group"
      :class="{ 'c-facts__group_together': group.together }"
    >
      <span
        v-for="{ part, index, marked } in group.entries"
        :key="`${String(index)}:${part}`"
        class="c-facts__item"
      >
        <c-divider v-if="index > 0" class="c-facts__rule" variant="vertical" />
        <span
          class="c-facts__part"
          :class="{
            'c-facts__part_fluid': !wrapped && index === fluid,
            'c-facts__part_mark': marked,
          }"
          data-part
        >
          {{ part }}
        </span>
      </span>
    </span>
  </span>
</template>

<style lang="sass" scoped>
.c-facts
  display: flex
  align-items: center
  gap: space(2)
  min-width: 0

.c-facts_wrap
  flex-wrap: wrap
  column-gap: space(2)
  row-gap: 0

.c-facts__group
  display: contents

// the last facts that wrap together: the group is one flex item, so the line breaks before it and never inside it
.c-facts_wrap .c-facts__group_together
  display: inline-flex
  flex: none
  align-items: center
  gap: space(2)

.c-facts__item
  display: contents

// `fit`: the first line only (a line of the label style); a part wider than the column gets
// an ellipsis of its own
.c-facts_fit
  max-height: lh(1)
  overflow: hidden

.c-facts_fit .c-facts__item
  max-width: 100%

.c-facts_fit .c-facts__part
  flex: 0 1 auto
  min-width: 0
  +truncate

// a hairline stays with the part after it; `markLineStarts` hides the one that would start a line
.c-facts_wrap .c-facts__item
  display: inline-flex
  align-items: center
  gap: space(2)
  white-space: nowrap

.c-facts__item[data-line-start]
  position: relative

.c-facts__item[data-line-start] .c-facts__rule
  visibility: hidden

.c-facts__part
  flex: none
  font-variant-numeric: tabular-nums
  white-space: nowrap

.c-facts__part_mark
  +tone(2)

.c-facts__part_fluid
  flex: 0 1 auto
  min-width: 0
  +truncate
</style>
