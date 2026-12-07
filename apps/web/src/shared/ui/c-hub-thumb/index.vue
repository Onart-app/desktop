<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

import CIcon from '../icons/c-icon/index.vue';

import type { IconName } from '../icons/registry.ts';

/**
 * `<c-hub-thumb :src="hubImageUrl(repo.thumb, { w: 256 })" />` — a hub picture (a model's, a LoRA's) in a fixed box:
 * lazy and decoded off the main thread, cropped to cover. The caller passes the URL already sized (a row's 56 px box
 * takes `?w=256`); a tile adds `srcset` (`hubImageSrcset`) and the component says how wide its box is (`sizes`, read from the laid-out box), so a normal
 * screen loads the 256 preview and a 2× one the 768. With no `src`, or when it fails to load, the `fallback` (the owner's
 * picture: the studio answers 204 for an owner with none, which counts as failing) takes its place, and when that is missing or fails too, the `icon` on the control fill (the `lora` icon by default; 48 px in the
 * tertiary tone on `card` and `tile`): a repo without a picture is a quiet placeholder and never a broken image. `size` is the box:
 * `row` (56), `card` (a catalog card's picture: a square as tall as the card's content box, 77: the two lines; the card asks for `?w=256`, sharp at 2×) or `tile` (160, a detail's strip). The parent places it.
 */
const props = withDefaults(
  defineProps<{
    src?: string | undefined;
    /** The width candidates of a tile (`256w, 768w`); with it the component sets `sizes` to its own box. */
    srcset?: string | undefined;
    /** The picture to try when `src` is missing or fails to load (an owner's); the icon shows when it fails too. */
    fallback?: string | undefined;
    size?: 'row' | 'tile' | 'card';
    /** What stands in for a missing or broken picture. */
    icon?: IconName;
  }>(),
  { src: undefined, srcset: undefined, fallback: undefined, size: 'row', icon: 'lora' },
);

// the box's width is the token's (`size(hub-thumb)`, `size(hub-card-thumb)`, `size(hub-tile)` in variables.sass): the component reads it from the laid-out box
// when it mounts, so the tokens stay the only owner of the three sizes
const box = ref<HTMLElement | null>(null);
const boxWidth = ref(0);
onMounted(() => {
  boxWidth.value = box.value?.offsetWidth ?? 0;
});
const sizes = computed(() =>
  props.srcset === undefined || boxWidth.value === 0 ? undefined : `${String(boxWidth.value)}px`,
);

// the pictures in the order they are tried; one that fails to load is skipped, and `shown` is the first that has not failed
const failed = ref<ReadonlySet<string>>(new Set());
const shown = computed(() =>
  [props.src, props.fallback].find((url) => url !== undefined && !failed.value.has(url)),
);
const fail = (url: string): void => {
  failed.value = new Set([...failed.value, url]);
};
// a source shown with a srcset is the entry's own: the owner's picture has none
const ownSource = computed(() => shown.value === props.src);
</script>

<template>
  <span ref="box" class="c-hub-thumb" :class="`c-hub-thumb_${size}`">
    <img
      v-if="shown !== undefined"
      :key="shown"
      class="c-hub-thumb__image"
      :src="shown"
      :srcset="ownSource ? srcset : undefined"
      :sizes="ownSource ? sizes : undefined"
      alt=""
      loading="lazy"
      decoding="async"
      data-testid="hub-thumb"
      @error="fail(shown)"
    />
    <c-icon v-else class="c-hub-thumb__icon" :name="icon" data-testid="hub-thumb-empty" />
  </span>
</template>

<style lang="sass" scoped>
.c-hub-thumb
  display: flex
  flex: none
  align-items: center
  justify-content: center
  overflow: hidden
  // the fill a picture has while it loads is the empty box's too: the icon stands on it
  background: var(--control)
  +squircle(sm)

.c-hub-thumb_row
  width: size(hub-thumb)
  height: size(hub-thumb)

.c-hub-thumb_card
  width: size(hub-card-thumb)
  height: size(hub-card-thumb)

.c-hub-thumb_tile
  width: size(hub-tile)
  height: size(hub-tile)

.c-hub-thumb__image
  width: 100%
  height: 100%
  object-fit: cover

.c-hub-thumb__icon
  +tone(3, icon)

// the big boxes carry the empty state's 48 px icon (as the gallery's), the 56 px row keeps the standard one
.c-hub-thumb_card .c-hub-thumb__icon,
.c-hub-thumb_tile .c-hub-thumb__icon
  width: size(icon-empty)
  height: size(icon-empty)
</style>
