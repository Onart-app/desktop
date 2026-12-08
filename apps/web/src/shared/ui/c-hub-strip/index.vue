<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { matchesNow } from '../../lib/index.ts';
import CHubThumb from '../c-hub-thumb/index.vue';
import CIconButton from '../c-icon-button/index.vue';
import CTooltip from '../c-tooltip/index.vue';

import type { IconName } from '../icons/registry.ts';

/** One picture of the strip: the small URL, the width candidates of a sharp screen, the prompt that made it. */
interface HubStripImage {
  /** The 256 px preview (`hubImageUrl(path, { w: 256 })`): the tile's `src`. */
  preview: string;
  /** `hubImageSrcset(path)`: the 256 and the 768 preview by width. */
  srcset?: string | undefined;
  /** The widget's prompt: the tile's hover. */
  prompt?: string | undefined;
}

/**
 * `<c-hub-strip :images="…" @open="(index, currentSrc) => …" />` — a card's pictures: a row of square tiles, two and a half of them in the strip's width, that scrolls sideways (the one place where something does:
 * a picture strip with its arrows; on the phone a swipe scrolls it). A tile is a button «Переглянути зображення N» (the prompt as its
 * hover) that emits `open` with its index and the URL the browser actually loaded for it (`currentSrc`), which the viewer
 * shows at once while the original loads. Fixed boxes, so nothing reflows when a picture loads. The edge the row continues
 * past fades, as the saved prompts' row does, and carries a 32 px ‹ or › button floating at the strip's inner edge (16 px in), centred
 * on the tiles and drawn only while that side continues; a press scrolls by whole tiles (as many as fit between the
 * gutters) and the tiles snap to the start. The buttons are siblings of the masked list, so the fade never dims them; they are
 * a PC form (a phone scrolls by touch) and the wheel is not taken over: Shift+wheel and a trackpad still scroll the row.
 * `emptyIcon` stands in for a tile with no picture (the `image` icon by default, the one the viewer shows for a picture it cannot load). The parent places it.
 */
const props = defineProps<{
  images: readonly HubStripImage[];
  /** The registry icon of a missing or broken tile (`image`, as the viewer's). */
  emptyIcon?: IconName;
}>();
const emit = defineEmits<{
  open: [index: number, currentSrc: string];
}>();

const list = ref<HTMLElement | null>(null);
/** The tile buttons by index: the targets of the prompts' hints. */
const tileEls = ref<(HTMLElement | null)[]>([]);
const previous = ref<InstanceType<typeof CIconButton> | null>(null);
const next = ref<InstanceType<typeof CIconButton> | null>(null);
const fadeStart = ref(false);
const fadeEnd = ref(false);
/** How far the strip may be short of an edge before that edge counts as reached (sub-pixel scroll positions). */
const EDGE_SLACK = 2;

/** Which side continues: the fades and the buttons follow it. */
function measure(): void {
  const row = list.value;
  if (row === null) {
    return;
  }
  fadeStart.value = row.scrollLeft > EDGE_SLACK;
  fadeEnd.value = row.scrollLeft + row.clientWidth < row.scrollWidth - EDGE_SLACK;
}

const number = (value: string): number => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Scrolls by a page: the whole tiles that fit between the two gutters, at least one. */
function page(direction: 1 | -1): void {
  const row = list.value;
  const tile = row?.firstElementChild;
  if (row === null || !(tile instanceof HTMLElement)) {
    return;
  }
  const style = getComputedStyle(row);
  const gap = number(style.columnGap);
  const gutter = number(style.paddingLeft);
  const step = tile.offsetWidth + gap;
  const tiles = Math.max(1, Math.floor((row.clientWidth - 2 * gutter + gap) / step));
  row.scrollBy({
    left: direction * tiles * step,
    behavior: matchesNow('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth',
  });
}

/** The name of the tile at `index` (counted from 0), which a screen reader says by its place from 1. */
const viewLabel = (index: number): string => w().web.shared.ui.hub.viewImage(index + 1);

/** A tile reports its index and the picture the browser really loaded for it. */
function open(index: number, event: MouseEvent): void {
  const image = (event.currentTarget as HTMLElement).querySelector('img');
  emit('open', index, image?.currentSrc || (image?.getAttribute('src') ?? ''));
}

// a button that goes away with the focus on it would drop the focus to the body: it goes to the tile at that end instead
function keepFocus(button: InstanceType<typeof CIconButton> | null, atEnd: 'first' | 'last'): void {
  const element = button?.$el as HTMLElement | undefined;
  if (element === undefined || document.activeElement !== element) {
    return;
  }
  const tiles = list.value?.querySelectorAll<HTMLElement>('button');
  (atEnd === 'first' ? tiles?.[0] : tiles?.[tiles.length - 1])?.focus({ preventScroll: true });
}
watch(fadeStart, (shown) => {
  if (!shown) {
    keepFocus(previous.value, 'first');
  }
});
watch(fadeEnd, (shown) => {
  if (!shown) {
    keepFocus(next.value, 'last');
  }
});

let observer: ResizeObserver | undefined;
onMounted(() => {
  measure();
  if (typeof ResizeObserver !== 'undefined' && list.value !== null) {
    observer = new ResizeObserver(measure);
    observer.observe(list.value);
  }
});
onBeforeUnmount(() => {
  observer?.disconnect();
});
watch([() => props.images.length, list], () => {
  void nextTick(measure);
});
</script>

<template>
  <div class="c-hub-strip" data-testid="hub-strip">
    <ul
      ref="list"
      class="c-hub-strip__list"
      :class="{
        'c-hub-strip__list_fade-start': fadeStart,
        'c-hub-strip__list_fade-end': fadeEnd,
      }"
      data-testid="hub-strip-list"
      @scroll.passive="measure"
    >
      <li
        v-for="(image, index) in images"
        :key="`${index}:${image.preview}`"
        class="c-hub-strip__item"
      >
        <button
          :ref="(el: unknown) => (tileEls[index] = el as HTMLElement | null)"
          class="c-hub-strip__tile"
          type="button"
          :aria-label="viewLabel(index)"
          data-testid="hub-strip-tile"
          @click="open(index, $event)"
        >
          <c-hub-thumb
            class="c-hub-strip__thumb"
            size="tile"
            :src="image.preview"
            :srcset="image.srcset"
            :icon="emptyIcon ?? 'image'"
          />
          <c-tooltip :target="tileEls[index] ?? null" :text="image.prompt ?? ''" />
        </button>
      </li>
    </ul>
    <div class="c-hub-strip__steps">
      <c-icon-button
        v-show="fadeStart"
        ref="previous"
        class="c-hub-strip__step"
        icon="chevron-left"
        :label="w().web.shared.ui.hub.previousPage"
        scrim
        data-testid="hub-strip-previous"
        @click="page(-1)"
      />
      <c-icon-button
        v-show="fadeEnd"
        ref="next"
        class="c-hub-strip__step c-hub-strip__step_next"
        icon="chevron-right"
        :label="w().web.shared.ui.hub.nextPage"
        scrim
        data-testid="hub-strip-next"
        @click="page(1)"
      />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the wrapper holds the buttons beside the masked list, so the fade never dims them
.c-hub-strip
  position: relative
  container-type: inline-size

// square tiles, 2.5 to the strip's width, in a row that scrolls sideways; the edge it continues past fades (as the saved prompts' row) and the tiles snap to the start
.c-hub-strip__list
  --tile: calc((100cqw - 2 * #{space(4)} - 2 * #{space(2)}) / #{$hub-strip-tiles})
  display: flex
  gap: space(2)
  margin: 0
  padding: space(3) space(4)
  overflow-x: auto
  overscroll-behavior-x: contain
  scroll-padding-inline: space(4)
  scroll-snap-type: x proximity
  list-style: none
  scrollbar-width: none
  --fade-from: 0%
  --fade-to: 100%
  mask-image: linear-gradient(to right, transparent, level(1) var(--fade-from), level(1) var(--fade-to), transparent)

.c-hub-strip__list_fade-start
  --fade-from: #{space(6)}

.c-hub-strip__list_fade-end
  --fade-to: calc(100% - #{space(6)})

.c-hub-strip__item
  flex: none
  scroll-snap-align: start

// the picture fills the tile: the strip's width decides its side
.c-hub-strip__thumb
  width: var(--tile)
  height: var(--tile)

// the whole tile is the button; the picture inside is the thumbnail's
.c-hub-strip__tile
  display: block
  padding: 0
  cursor: pointer
  +squircle(sm)

// the band of the tiles (the list's 12 px above and below them), the buttons 16 px in from its ends and centred on the tiles; the band takes
// no press itself, so the tiles under it stay clickable and the wheel and drags reach the list
.c-hub-strip__steps
  position: absolute
  inset: space(3) space(4)
  display: flex
  align-items: center
  pointer-events: none
  // a phone scrolls by touch
  +phone(display, none)

.c-hub-strip__step
  pointer-events: auto

// › alone (nothing before it) still stands at the end
.c-hub-strip__step_next
  margin-left: auto
</style>
