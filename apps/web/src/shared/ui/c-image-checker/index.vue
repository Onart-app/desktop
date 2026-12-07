<script setup lang="ts">
import { computed } from 'vue';

import { screenBox } from '../c-image-stage/zoom.ts';

import type { Size } from '../c-image-stage/zoom.ts';
import type { ZoomState } from '../c-image-stage/use-zoom.ts';

/**
 * `<c-image-checker :zoom :size :at />` — the transparency checkerboard under a viewer's picture, nailed to the
 * screen: a layer that is never transformed, laid over the picture's box on screen (`screenBox`) and clipped to it, its pattern
 * anchored to the view's corner, so it neither scales nor moves while the picture is zoomed or panned and slides over it. The cell
 * and the tones are the gallery's (`+checker`). The parent makes it `position: absolute` at the offset parent's top-left (where the
 * picture's own transform starts) and draws it before the picture; `--checker-radius` rounds its corners like the picture's.
 */
const props = defineProps<{
  /** The view's zoom state: the box follows it. */
  zoom: ZoomState;
  /** The picture's pixel size, or `undefined` while it is not known: nothing is drawn. */
  size: Size | undefined;
  /** Where the layer stands inside the common box the zoom is of, in that box's px (the second frame of a comparison); default: the corner. */
  at?: { x: number; y: number } | undefined;
}>();

const box = computed(() => {
  if (props.size === undefined) {
    return undefined;
  }
  const one = screenBox(props.zoom.zoom.value, props.size);
  const { scale } = props.zoom.zoom.value;
  return { ...one, x: one.x + (props.at?.x ?? 0) * scale, y: one.y + (props.at?.y ?? 0) * scale };
});
const px = (value: number): string => `${String(value)}px`;
</script>

<template>
  <div
    v-if="box"
    class="c-image-checker"
    :class="{
      'c-image-checker_pending': !zoom.ready.value,
      'c-image-checker_animated': zoom.animated.value,
    }"
    :style="{
      '--checker-x': px(box.x),
      '--checker-y': px(box.y),
      '--checker-w': px(box.width),
      '--checker-h': px(box.height),
    }"
    aria-hidden="true"
    data-testid="image-checker"
  />
</template>

<style lang="sass" scoped>
// the box's place on the screen; the pattern starts at the view's corner (the box's own origin is moved back), so it never moves
.c-image-checker
  top: var(--checker-y)
  left: var(--checker-x)
  width: var(--checker-w)
  height: var(--checker-h)
  border-radius: var(--checker-radius, 0)
  pointer-events: none
  +checker
  background-position: calc(-1 * var(--checker-x)) calc(-1 * var(--checker-y))

// not placed yet (the stage has no size): nothing is drawn at a wrong place
.c-image-checker_pending
  visibility: hidden

// a key or a double click changes the level: the box glides as the picture does
.c-image-checker_animated
  +glide(top left width height background-position, base)
</style>
