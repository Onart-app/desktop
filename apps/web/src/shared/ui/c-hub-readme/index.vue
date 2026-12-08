<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { readmeChunks, useEndReached } from '../../lib/index.ts';
import CDoc from '../c-doc/index.vue';
import CHubSection from '../c-hub-section/index.vue';

import type { Doc } from '@onart/contracts';

/**
 * `<c-hub-readme test-prefix="llm" :doc="description" />` — «Опис» of a hub model's page, which stands a step under the main block with no hairline between (the block's fill parts them): the description as its source wrote it (`c-doc`: headings, lists, tables, pictures) cut at 4 lines of height, and, only when it really is cut, the text link «Читати
 * повністю» at its end, which shows the whole description in place (the link goes with it): it is drawn a chunk (`readmeChunks`, a few blocks) at a time, the next one as the end of the drawn part comes into view, so a long card is read to its end however long it is. At the end of the opened text the same kind of link, «Згорнути», cuts it back to 4 lines; the description's head stays in view, so the page scrolls back to it when it is above the view.
 * The cut is read from the laid-out text, so a text that fits has no link, and a window that grows until it fits takes it away. Test ids: `<test-prefix>-readme` (the text), `-readme-more` (the link that opens), `-readme-less` (the one that folds).
 */
const props = defineProps<{ testPrefix: string; doc: Doc }>();

const root = ref<HTMLElement | null>(null);
const box = ref<HTMLElement | null>(null);
const whole = ref(false);
/** The blocks in chunks: drawn one at a time (all at once where nothing can tell that the end is in view). */
const chunks = computed(() => readmeChunks(props.doc));
const lazy = typeof IntersectionObserver !== 'undefined';
/** How many chunks are drawn once the text is opened. */
const drawn = ref(1);
const end = ref<HTMLElement | null>(null);
/** Chunks wait beyond the drawn ones. */
const waiting = computed(() => lazy && drawn.value < chunks.value.length);
/** The blocks on the page: the first chunk while folded, the drawn ones when opened. */
const shown = computed(() =>
  lazy ? chunks.value.slice(0, whole.value ? drawn.value : 1).flat() : props.doc,
);
useEndReached(
  end,
  () => drawn.value,
  () => {
    drawn.value += 1;
  },
);
const cut = ref(false);
/** The description is taller than its 4 lines: once seen, so the opened text can fold back. */
const long = ref(false);
/** «Читати повністю» is shown: the text is cut, or more of it waits to be drawn. */
const canOpen = computed(() => cut.value || (!whole.value && lazy && chunks.value.length > 1));
/** «Згорнути» is shown: the opened text was long. */
const canFold = computed(() => whole.value && long.value);
let observer: ResizeObserver | undefined;

/** Whether the clamp hides a line: the text is taller than its box. */
function measure(): void {
  const el = box.value;
  cut.value = !whole.value && el !== null && el.scrollHeight > el.clientHeight + 1;
  if (cut.value) {
    long.value = true;
  }
}

onMounted(() => {
  if (typeof ResizeObserver !== 'undefined' && box.value !== null) {
    observer = new ResizeObserver(measure);
    observer.observe(box.value);
  }
  measure();
});
watch(
  () => props.doc,
  () => {
    whole.value = false;
    drawn.value = 1;
    long.value = false;
    void nextTick(measure);
  },
);
onBeforeUnmount(() => {
  observer?.disconnect();
});

function readWhole(): void {
  whole.value = true;
  long.value = true;
  cut.value = false;
}

/** Cuts the text back and, when the head is above the view, brings it into view. */
function fold(): void {
  whole.value = false;
  drawn.value = 1;
  void nextTick(() => {
    measure();
    root.value?.scrollIntoView({ block: 'nearest' });
  });
}
</script>

<template>
  <div ref="root" class="c-hub-readme">
    <c-hub-section :title="w().web.shared.ui.hub.readme" :divider="false">
      <div
        ref="box"
        class="c-hub-readme__text"
        :class="{ 'c-hub-readme__text_whole': whole }"
        :data-testid="`${testPrefix}-readme`"
        data-cut-ok="a folded description is cut at 4 lines of height, its own button opens it whole"
      >
        <c-doc :blocks="shown" />
      </div>
      <div v-if="whole && waiting" ref="end" class="c-hub-readme__end" />
      <div v-if="canOpen || canFold" class="c-hub-readme__foot">
        <button
          v-if="canOpen"
          type="button"
          class="c-hub-readme__more"
          :data-testid="`${testPrefix}-readme-more`"
          @click="readWhole"
        >
          {{ w().common.readFull }}
        </button>
        <button
          v-else
          type="button"
          class="c-hub-readme__more"
          :data-testid="`${testPrefix}-readme-less`"
          @click="fold"
        >
          {{ w().common.collapse }}
        </button>
      </div>
    </c-hub-section>
  </div>
</template>

<style lang="sass" scoped>
// a step (16 px) under the main block: the section's head keeps its 12, and 4 more stand above it
.c-hub-readme
  display: flex
  flex-direction: column
  padding-top: space(1)

// folded, the description is cut at 4 lines of height, 84 px (the 4 px above them are the padding); opened, it is whole. The space under it is a
// margin, not padding: the cut falls at the padding box, so a padding would let the next line peek out
.c-hub-readme__text
  margin: 0 0 space(2)
  +page-padding
  padding-block: space(1) 0
  max-height: size(readme-fold-h)
  overflow: hidden

.c-hub-readme__text_whole
  max-height: none
  overflow: visible

// the marker the next chunk waits for: no height of its own
.c-hub-readme__end
  min-height: size(hairline)

// the row of «Читати повністю» and «Згорнути»: on the page's side inset, 12 under the link (the text above has its own 8)
.c-hub-readme__foot
  display: flex
  +page-padding
  padding-top: 0

// a plain text link at the end of the text, in the secondary tone, the primary one under the pointer
.c-hub-readme__more
  padding: 0
  background: none
  cursor: pointer
  +text(label, 2)
  +tone(2)
  +can-hover
    &:hover
      +tone(1)
  &:focus-visible
    +focus-ring
</style>
