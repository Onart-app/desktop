<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../i18n/index.ts';
import { useDecoded } from '../c-image-stage/use-decoded.ts';

import type { Size } from '../c-image-stage/zoom.ts';
import type { ZoomState } from '../c-image-stage/use-zoom.ts';

/**
 * `<c-image-picture :item-key :size :src :stand-in :zoom :shown />` — the zoomed picture of a viewer (moved
 * to `shared/ui`; the desktop stage, the phone's preview and the model card's phone viewer all draw this
 * one): a box of the picture's own width and height in CSS px
 * that `translate` and `scale` (a `useZoom` state of the view it stands in) move. `shown`
 * puts the images in: `standIn` (the 1600 px preview the gallery's slides already hold, a card tile's `currentSrc`) and
 * `src`, the original, over it, invisible until it has decoded. The images only fill the box, so the proportions are
 * the picture's at any level; they are never sized in px themselves, because the global `img { max-width: 100% }`
 * would squeeze an image set to the picture's width inside a narrower stage (the phone's 100 % view once did). The
 * parent places the box (`position: absolute` at the stage's top-left, where the transform's origin is) and says whether
 * it takes the pointer (the stage's right click, `pointer-events`) and how its corners look (`border-radius` is passed on
 * to the images). The default slot lays an owner's layer over the images, in the box and so in the frame's own pixels: it moves and
 * scales with the picture (`--zoom-s` is the scale), whether or not `shown` has put the images in; its content sets its own
 * `pointer-events`. Test ids start with `testid` (`preview-picture`, `preview-stand-in`, `preview-zoom-image` by default; `imageId` renames the last).
 */
const props = withDefaults(
  defineProps<{
    /** Names the item shown; a new key decodes afresh. */
    itemKey: string;
    /** The picture's pixel size, or `undefined` while it is not known: nothing is drawn. */
    size: Size | undefined;
    /** The original. */
    src: string;
    /** Shown until the original has decoded. */
    standIn?: string | undefined;
    zoom: ZoomState;
    /** The picture is on: the images are in. When it is off the parent's own slides show and the box stays empty. */
    shown: boolean;
    /** The `alt` of the original. */
    alt?: string | undefined;
    /** The prefix of every test id. */
    testid?: string;
    /** The original's test id after the prefix: the phone's slides own `image`, so its zoomed original is `zoom-image`. */
    imageId?: string;
    /** The picture is of another shape than the box: it is fitted inside, whole, not stretched (the comparison's second frame). */
    contain?: boolean;
    /**
     * Where the box stands inside the common box the zoom is of, in that box's own px (the comparison's second frame, fitted
     * inside the first one's box, `containBox`): it moves and scales with the zoom as if the whole box did. Default: the corner.
     */
    at?: { x: number; y: number } | undefined;
  }>(),
  {
    standIn: undefined,
    testid: 'preview',
    imageId: 'zoom-image',
    contain: false,
    at: undefined,
  },
);

const altShown = computed(() => props.alt ?? w().web.shared.ui.frame);

const { original, decoded, onLoad } = useDecoded(() => props.itemKey);
</script>

<template>
  <div
    v-if="size"
    class="c-image-picture"
    :class="{
      'c-image-picture_pending': !zoom.ready.value,
      'c-image-picture_moving': zoom.moving.value,
      'c-image-picture_animated': zoom.animated.value,
      'c-image-picture_contain': contain,
    }"
    :style="{
      '--zoom-x': `${String(zoom.zoom.value.x)}px`,
      '--zoom-y': `${String(zoom.zoom.value.y)}px`,
      '--zoom-s': String(zoom.zoom.value.scale),
      '--picture-w': `${String(size.width)}px`,
      '--picture-h': `${String(size.height)}px`,
      '--picture-ox': `${String(at?.x ?? 0)}px`,
      '--picture-oy': `${String(at?.y ?? 0)}px`,
    }"
    :data-testid="`${testid}-picture`"
  >
    <template v-if="shown">
      <img
        v-if="!decoded && standIn"
        class="c-image-picture__fill"
        :src="standIn"
        alt=""
        draggable="false"
        :data-testid="`${testid}-stand-in`"
      />
      <img
        ref="original"
        class="c-image-picture__fill c-image-picture__fill_original"
        :class="{
          'c-image-picture__fill_ready': decoded,
          'c-image-picture__fill_crisp': zoom.crisp.value,
        }"
        :src="src"
        :alt="altShown"
        draggable="false"
        decoding="async"
        :data-testid="`${testid}-${imageId}`"
        @load="onLoad"
      />
    </template>
    <slot />
  </div>
</template>

<style lang="sass" scoped>
// the frame's own pixels in CSS px, moved and scaled by the zoom
.c-image-picture
  width: var(--picture-w)
  height: var(--picture-h)
  // `at` offsets the box and moves the origin back by the same, so the zoom turns about the common box's corner
  margin: var(--picture-oy) 0 0 var(--picture-ox)
  transform: translate(var(--zoom-x), var(--zoom-y)) scale(var(--zoom-s))
  transform-origin: calc(-1 * var(--picture-ox)) calc(-1 * var(--picture-oy))

// not placed yet (the stage has no size): nothing is drawn at a wrong place
.c-image-picture_pending
  visibility: hidden

// a gesture runs: the layer is promoted; once it ends the picture is drawn at its own scale again, crisp
.c-image-picture_moving
  will-change: transform

.c-image-picture_animated
  +glide(transform, base)

// a picture of another shape than the box lies whole inside it
.c-image-picture_contain .c-image-picture__fill
  object-fit: contain

// the original is over the 1600 px stand-in, invisible until it has decoded
.c-image-picture__fill
  position: absolute
  inset: 0
  display: block
  width: 100%
  height: 100%
  border-radius: inherit
  pointer-events: none
  user-select: none
  -webkit-touch-callout: none

.c-image-picture__fill_original
  opacity: 0

.c-image-picture__fill_ready
  opacity: 1

// zoomed in past 100 % a pixel of the frame is a square, not a smear
.c-image-picture__fill_crisp
  image-rendering: pixelated
</style>
