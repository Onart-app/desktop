<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { canCopyText, isCut } from '../../../shared/lib/index.ts';
import { CTooltip } from '../../../shared/ui/index.ts';
import { splitFileName } from '../frame-info.ts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/**
 * `<c-preview-title :name :copyable :labelled @copy />` — the viewer's title: the frame's file name with its extension on one line.
 * A long name gives way in the middle (`start…_s133.png`, `splitFileName`: the head truncates, the last word and the extension
 * stay), so the seed or the index that tells one frame from the next is always seen. A click, Enter or Space asks
 * the viewer to copy the name (`copy` with «імʼя файлу»; it points an agent at one picture, and the
 * viewer's one clipboard path says so in its toast). Its tooltip reads «Скопіювати імʼя: <the full name>»; while the frame
 * is not loaded (`copyable` off) the name is plain text, its tooltip the name only when cut.
 * The root is the dialog's label
 * (`#c-preview-title`) unless `labelled` is off (the second column of a comparison); the parent's class sizes it. The name is a
 * `role="button"` span, not a `<button>`, so the head keeps its buttons to the icons.
 */
const props = withDefaults(
  defineProps<{
    /** The file name, or «Кадр» while the frame loads. */
    name: string;
    /** The name is a file's: a click copies it. */
    copyable: boolean;
    /** This title labels the dialog (`#c-preview-title`). */
    labelled?: boolean;
  }>(),
  { labelled: true },
);

const emit = defineEmits<{
  /** The name was asked to be copied: `what` names it for the toast, `value` is the text. */
  copy: [what: string, value: string];
}>();

// a page with no clipboard cannot copy the name: it stays plain text
const copies = computed(() => props.copyable && canCopyText());

const target = ref<HTMLElement | null>(null);
const head = ref<HTMLElement | null>(null);
const tail = ref<HTMLElement | null>(null);
// the name does not fit its room: the head or the tail shows «…»
const cut = ref(false);
let observer: ResizeObserver | undefined;

const hint = (): string => {
  if (copies.value) {
    return t().copy.name(props.name);
  }
  return cut.value ? props.name : '';
};

/** What the line draws: the name split for its middle ellipsis. */
const parts = computed(() => splitFileName(props.name));

function measure(): void {
  cut.value = isCut(head.value) || isCut(tail.value);
}

function copy(): void {
  if (copies.value) {
    emit('copy', t().block.fileNameCopy, props.name);
  }
}

onMounted(() => {
  measure();
  if (typeof ResizeObserver !== 'undefined' && target.value !== null) {
    observer = new ResizeObserver(measure);
    observer.observe(target.value);
  }
});
onBeforeUnmount(() => {
  observer?.disconnect();
});
watch(
  () => props.name,
  () => {
    void nextTick(measure);
  },
);
</script>

<template>
  <component
    :is="labelled ? 'h2' : 'span'"
    :id="labelled ? 'c-preview-title' : undefined"
    class="c-preview-title"
  >
    <span
      ref="target"
      class="c-preview-title__name"
      :class="{ 'c-preview-title__name_copyable': copies }"
      :role="copies ? 'button' : undefined"
      :tabindex="copies ? 0 : undefined"
      @click="copy"
      @keydown.enter.prevent="copy"
      @keydown.space.prevent="copy"
    >
      <span
        ref="head"
        class="c-preview-title__head"
        data-cut-ok="a long title cuts its head and keeps its tail, the whole title in the tooltip"
        >{{ parts.head }}</span
      >
      <span ref="tail" class="c-preview-title__tail">{{ parts.tail }}</span>
      <c-tooltip :target="target" :text="hint()" />
    </span>
  </component>
</template>

<style lang="sass" scoped>
.c-preview-title
  margin: 0

// the name sits in a line of its own, as wide as the name and no wider than the title's room: the head gives way, the tail stays
// in a row (`+row`) the name is a box of the row's height, as the buttons beside it are; elsewhere it is as high as its line
.c-preview-title__name
  display: inline-flex
  align-items: center
  max-width: 100%
  height: var(--row-h, auto)
  vertical-align: top

.c-preview-title__head
  flex: 0 1 auto
  min-width: 0
  +truncate

.c-preview-title__tail
  flex: none
  // the last word and the extension stay whole while the head gives way; only a last word wider than the title itself is cut
  max-width: 100%
  +truncate
  white-space: pre

.c-preview-title__name_copyable
  cursor: pointer

.c-preview-title__name_copyable:focus-visible
  +focus-ring
</style>
