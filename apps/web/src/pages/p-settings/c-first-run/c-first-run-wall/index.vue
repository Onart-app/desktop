<script setup lang="ts">
import { computed, ref } from 'vue';

import { postcardFrame, usePlayClock, useSvgRefs, useSway } from '../../../../shared/lib/index.ts';
import { CSoftBackdrop, O_OUTER_PATH, O_PATH } from '../../../../shared/ui/index.ts';
import { loadWall, useWallPictures, WALL_COUNT } from './wall-pictures.ts';
import { wallView } from './wall-view.ts';

import type { SoftOptions } from '../../../../shared/lib/index.ts';
import type { WallLoader } from './wall-pictures.ts';

/**
 * `<c-first-run-wall />` — the first-run window's left page: the studio's own wallpapers on the soft backdrop (`c-soft-backdrop`) under the
 * Onart O. The page holds the wallpaper dimmed and blurred (made once per wallpaper, never per frame) and the O shows the same wallpaper
 * sharp and unshaded through its stroke, a tenth nearer and swaying against the page (`useSway`). A wallpaper stays 6 s and the next grows
 * from the O's middle outward, in the O and on the page at once, on the postcard's own timeline (`postcardFrame`). It plays while it is
 * mounted and the window is visible (`usePlayClock`); reduced motion shows the first wallpaper still. Decorative (`aria-hidden`). `load`
 * makes a wallpaper ready (the studio's own by default).
 */
const props = defineProps<{ load?: WallLoader | undefined }>();

const { id, url } = useSvgRefs('c-first-run-wall');

const still =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const { now } = usePlayClock(still);
const sway = useSway(now, still);

const backdrop = ref<InstanceType<typeof CSoftBackdrop> | null>(null);
const box = computed(() => backdrop.value?.box ?? { width: 0, height: 0, mark: 0 });
const view = computed(() => `0 0 ${String(box.value.width)} ${String(box.value.height)}`);

const frame = computed(() => postcardFrame(now.value, WALL_COUNT, still));
/** The wallpapers to hold ready: the standing one and the one growing, and the next, so it is decoded before its turn. */
const wantedKey = computed(() => {
  const last = frame.value.layers.at(-1)?.index ?? 0;
  const shown = frame.value.layers.map((layer) => layer.index);
  return (still ? shown : [...shown, (last + 1) % WALL_COUNT]).join(',');
});
const wanted = computed(() => wantedKey.value.split(',').map(Number));
const soft = computed<SoftOptions | null>(() => {
  const tokens = backdrop.value?.tokens;
  return tokens === undefined || box.value.width === 0
    ? null
    : { width: box.value.width, height: box.value.height, blur: tokens.blur, dim: tokens.dim };
});
const pictures = useWallPictures(wanted, soft, props.load ?? loadWall);

const scene = computed(() => wallView(frame.value, box.value, sway.value));
const mark = computed(() => scene.value.mark);
/** What is drawn: each layer of the view whose wallpaper is ready, with its clips named. */
const drawn = computed(() =>
  scene.value.layers.flatMap((layer, at) => {
    const picture = pictures.value.get(layer.index);
    return picture === undefined
      ? []
      : [
          {
            ...layer,
            soft: picture.soft,
            sharp: picture.sharp,
            pageClipId: id(`page-${String(at)}`),
            lensClipId: id(`lens-${String(at)}`),
            pageRef: layer.pageClip === null ? undefined : url(`page-${String(at)}`),
            lensRef: layer.lensClip === null ? undefined : url(`lens-${String(at)}`),
          },
        ];
  }),
);
const standing = computed(() => String(frame.value.layers.at(-1)?.index ?? 0));
const moving = computed(() => frame.value.layers.length > 1);
</script>

<template>
  <c-soft-backdrop
    ref="backdrop"
    class="c-first-run-wall"
    :still="still"
    aria-hidden="true"
    data-testid="first-run-wall"
    :data-picture="standing"
    :data-moving="moving"
    :data-loading="drawn.length === 0"
    :data-still="still"
  >
    <template #picture>
      <svg
        class="c-first-run-wall__layer"
        :viewBox="view"
        preserveAspectRatio="none"
        focusable="false"
        data-row-free
        data-gap-free
      >
        <defs>
          <template v-for="layer in drawn" :key="layer.pageClipId">
            <clipPath v-if="layer.pageClip !== null" :id="layer.pageClipId">
              <path :d="O_OUTER_PATH" :transform="layer.pageClip" />
            </clipPath>
          </template>
        </defs>
        <g v-for="layer in drawn" :key="layer.index" :clip-path="layer.pageRef">
          <image
            :href="layer.soft"
            :width="box.width"
            :height="box.height"
            preserveAspectRatio="none"
            :transform="layer.page"
          />
        </g>
      </svg>
    </template>
    <template #mark>
      <svg
        class="c-first-run-wall__layer"
        :viewBox="view"
        preserveAspectRatio="none"
        focusable="false"
        data-row-free
        data-gap-free
      >
        <defs>
          <clipPath :id="id('ring')">
            <path :d="O_PATH" clip-rule="evenodd" :transform="mark" />
          </clipPath>
          <template v-for="layer in drawn" :key="layer.lensClipId">
            <clipPath v-if="layer.lensClip !== null" :id="layer.lensClipId">
              <path :d="O_OUTER_PATH" :transform="layer.lensClip" />
            </clipPath>
          </template>
        </defs>
        <g :clip-path="url('ring')">
          <g v-for="layer in drawn" :key="layer.index" :clip-path="layer.lensRef">
            <image
              :href="layer.sharp"
              :width="box.width"
              :height="box.height"
              preserveAspectRatio="xMidYMid slice"
              :transform="layer.lens"
            />
          </g>
        </g>
      </svg>
    </template>
  </c-soft-backdrop>
</template>

<style lang="sass" scoped>
// the left page: the whole page of the book, the O in its middle, two thirds of the page's width
.c-first-run-wall
  --soft-mark: #{size(first-run-mark)}
  flex: 1

// a layer of pictures over the page's own box: its drawing is in the page's pixels
.c-first-run-wall__layer
  position: absolute
  inset: 0
  display: block
  width: 100%
  height: 100%
  pointer-events: none
</style>
