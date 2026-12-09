<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { COnartMark } from '../../../../shared/ui/index.ts';
import { coverFrame, usePlayClock } from '../../../../shared/lib/index.ts';
import { loadWall, useWallPictures, WALL_COUNT } from './wall-pictures.ts';
import { wallView } from './wall-view.ts';

import type { WallLoader } from './wall-pictures.ts';

/**
 * `<c-first-run-wall />` — the first-run window's left page: the studio's own wallpapers under the shade (`shade()`) with the Onart O over
 * them in white (`text-ink(1)` of the dark look), plain: no blur, no grain, no glow. Each wallpaper floats in from the middle by a slow
 * scale up, then holds with a slow drift and a light rotation, and the next fades in over it as it scales up (`coverFrame`). A wallpaper is
 * always larger than the page needs for its turn and drift (`coverPlace`), so no edge of it is ever seen. It plays while it is mounted
 * and the window is visible (`usePlayClock`); reduced motion shows the first wallpaper still. The page keeps the dark look in either theme
 * (it lies on a picture). Decorative (`aria-hidden`). `load` makes a wallpaper ready (the studio's own by default).
 */
const props = defineProps<{ load?: WallLoader | undefined }>();

const still =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const { now } = usePlayClock(still);

const root = ref<HTMLElement | null>(null);
const box = ref({ width: 0, height: 0 });
let observer: ResizeObserver | null = null;
const measure = (): void => {
  const rect = root.value?.getBoundingClientRect();
  box.value = { width: rect?.width ?? 0, height: rect?.height ?? 0 };
};
onMounted(() => {
  measure();
  if (root.value !== null && typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(measure);
    observer.observe(root.value);
  }
});
onBeforeUnmount(() => {
  observer?.disconnect();
});

const frame = computed(() => coverFrame(now.value, WALL_COUNT, still));
/** The wallpapers to hold ready: those standing, and the next, so it is decoded before its turn. */
const wantedKey = computed(() => {
  const last = frame.value.layers.at(-1)?.index ?? 0;
  const shown = frame.value.layers.map((layer) => layer.index);
  return (still ? shown : [...shown, (last + 1) % WALL_COUNT]).join(',');
});
const wanted = computed(() => wantedKey.value.split(',').map(Number));
const pictures = useWallPictures(wanted, props.load ?? loadWall);

/** What is drawn: each layer whose wallpaper is ready, once the page is measured. */
const drawn = computed(() =>
  box.value.width === 0
    ? []
    : wallView(frame.value, box.value).flatMap((layer) => {
        const src = pictures.value.get(layer.index);
        return src === undefined ? [] : [{ ...layer, src }];
      }),
);
const standing = computed(() => String(frame.value.layers.at(-1)?.index ?? 0));
const moving = computed(() => frame.value.layers.length > 1);
</script>

<template>
  <div
    ref="root"
    class="c-first-run-wall"
    aria-hidden="true"
    data-testid="first-run-wall"
    :data-picture="standing"
    :data-moving="moving"
    :data-loading="drawn.length === 0"
    :data-still="still"
  >
    <img
      v-for="layer in drawn"
      :key="layer.order"
      class="c-first-run-wall__picture"
      :src="layer.src"
      :style="{ '--wall-place': layer.transform, '--wall-opacity': layer.opacity }"
      alt=""
      draggable="false"
    />
    <div class="c-first-run-wall__shade" />
    <c-onart-mark class="c-first-run-wall__mark" variant="o" size="splash" />
  </div>
</template>

<style lang="sass" scoped>
// the left page: the whole page of the book; it lies on a picture, so it keeps the dark look in either theme
.c-first-run-wall
  position: relative
  flex: 1
  display: flex
  align-items: center
  justify-content: center
  overflow: hidden
  isolation: isolate
  +dark-look
  background: surface(panel)

// a wallpaper covers the page whole: its place (scale, turn, drift) is the owner's, and never below what covers the page
.c-first-run-wall__picture
  position: absolute
  inset: 0
  width: 100%
  height: 100%
  object-fit: cover
  transform: var(--wall-place)
  opacity: var(--wall-opacity)
  will-change: transform, opacity
  pointer-events: none
  user-select: none

.c-first-run-wall__shade
  position: absolute
  inset: 0
  background: shade()

// the O in the middle of the page, over the shade, in the dark look's white
.c-first-run-wall__mark
  position: relative
  color: text-ink(1)
</style>
