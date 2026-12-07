<script setup lang="ts">
import { w } from '../../../i18n/index.ts';
import { computed, ref } from 'vue';

import CIconButton from '../../c-icon-button/index.vue';
import CImagePicture from '../../c-image-picture/index.vue';
import { useTouchStage } from '../../c-image-stage/use-touch-stage.ts';
import { useItemZoom } from '../../c-image-stage/use-item-zoom.ts';

import type { Size } from '../../c-image-stage/zoom.ts';
import type { StageLabels } from '../../c-image-stage/index.vue';

/**
 * The light viewer's phone form (the desktop stage has no phone mode, so this is its own composition): a 48 px
 * strip «Назад» · title · counter — with room at its end for the window's own buttons in the app, as the settings
 * page's bar leaves — over the picture full bleed, and 44 px chevrons for the steps. No footer, no scale, no level.
 * The picture is `c-image-picture` in the stage's `useZoom` (the view has no padding and no floating boxes, held at fit
 * while `provisional`), moved by the pinch, the one-finger pan and the double tap of `useTouchStage`; a mouse in a
 * narrow window double-clicks, drags and wheels. It exposes what `c-image-stage` exposes (`command`, `zoomed`, `armed`,
 * `hold`, `release`, `wheel`), so the viewer drives either form the same way. The zoom magnifies `src`, which the caller
 * makes the 1600 px preview, so the phone's 100 % is that preview's and the viewer shows no scale.
 */
const props = defineProps<{
  /** Names the item shown; a new key fits the next picture. */
  itemKey: string;
  src: string;
  standIn?: string | undefined;
  /** The picture's pixel size, or `undefined` while it is not known (nothing is drawn then). */
  size: Size | undefined;
  /** `size` is the stand-in's: the zoom is held at fit. */
  provisional: boolean;
  /** «2 / 5». */
  counter: string;
  title: string;
  hasPrevious: boolean;
  hasNext: boolean;
  labels: StageLabels;
  /** Nothing to show (the picture failed): the chevrons lose their scrim fill, which would be a dark square on the empty stage; so do they while the size is not yet known. */
  empty?: boolean;
}>();
const emit = defineEmits<{
  /** A chevron asks for a neighbour. */
  step: [direction: 'previous' | 'next'];
  /** «Назад». */
  close: [];
}>();

const view = ref<HTMLElement | null>(null);
const zoom = useItemZoom(
  view,
  ref([]),
  computed(() => props.size),
  { key: () => props.itemKey, provisional: computed(() => props.provisional) },
);
const touchStage = useTouchStage(zoom);
/** A picture is on the stage: its size is known and it did not fail; only then do the chevrons carry the scrim fill. */
const drawn = computed(() => props.empty !== true && props.size !== undefined);

defineExpose({
  /** Zooms around the view's centre: `in`, `out`, `fit`, `actual`. */
  command: zoom.command,
  /** Not at fit: Space arms a pan instead of closing. */
  zoomed: zoom.zoomed,
  /** Space is held while zoomed. */
  armed: zoom.armed,
  /** Space went down while zoomed. */
  hold: zoom.hold,
  /** Space went up: disarms and tells whether a drag moved the picture meanwhile. */
  release: zoom.release,
  /** A wheel event over the viewer: Ctrl zooms at the cursor, else it pans. */
  wheel: (event: WheelEvent) => {
    zoom.onWheel(event, true);
  },
});
</script>

<template>
  <div class="c-viewer-phone">
    <header class="c-viewer-phone__strip">
      <div class="c-viewer-phone__slot" @click="emit('close')">
        <c-icon-button icon="back" :label="w().web.shared.ui.back" data-testid="viewer-back" />
      </div>
      <h2 class="c-viewer-phone__title">{{ title }}</h2>
      <span class="c-viewer-phone__divider" aria-hidden="true" />
      <span class="c-viewer-phone__count" data-testid="viewer-count">{{ counter }}</span>
    </header>
    <div
      ref="view"
      class="c-viewer-phone__stage"
      data-testid="viewer-stage"
      data-zoom-stage
      @pointerdown="touchStage.down"
      @pointermove="touchStage.move"
      @pointerup="touchStage.up"
      @pointercancel="touchStage.cancel"
      @dblclick="touchStage.dblclick"
    >
      <c-image-picture
        class="c-viewer-phone__picture"
        :item-key="itemKey"
        :size="size"
        :src="src"
        :stand-in="standIn"
        :zoom="zoom"
        :shown="true"
        :alt="labels.alt"
        testid="viewer"
      />
      <div
        v-if="hasPrevious"
        class="c-viewer-phone__slot c-viewer-phone__step c-viewer-phone__step_prev"
        @pointerdown.stop
        @click="emit('step', 'previous')"
      >
        <c-icon-button icon="chevron-left" :label="labels.previous" :scrim="drawn" />
      </div>
      <div
        v-if="hasNext"
        class="c-viewer-phone__slot c-viewer-phone__step c-viewer-phone__step_next"
        @pointerdown.stop
        @click="emit('step', 'next')"
      >
        <c-icon-button icon="chevron-right" :label="labels.next" :scrim="drawn" />
      </div>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the strip, then the picture edge to edge
.c-viewer-phone
  display: grid
  grid-template-columns: minmax(0, 1fr)
  grid-template-rows: size(topbar) minmax(0, 1fr)
  min-height: 0

.c-viewer-phone__strip
  display: flex
  align-items: center
  gap: space(2)
  padding: 0 space(1)
  +surface(bar)
  +hairline(bottom)

.c-viewer-phone__title
  flex: 0 1 auto
  min-width: 0
  +text(title)
  +truncate

.c-viewer-phone__divider
  +divider-vertical

.c-viewer-phone__count
  flex: none
  +text(label, 3)
  font-variant-numeric: tabular-nums

// a 48 px hit area around a 32 px button: the whole slot is the target
.c-viewer-phone__slot
  display: flex
  flex: none
  align-items: center
  justify-content: center
  width: size(touch-target)
  height: size(touch-target)

// the stage: the picture contained edge to edge, no padding, radius or shadow; the finger is ours
.c-viewer-phone__stage
  position: relative
  min-height: 0
  overflow: hidden
  +surface(gallery)
  touch-action: none
  user-select: none
  -webkit-touch-callout: none

// the picture's box stands at the stage's top-left, the origin of its transform; the stage reads the pointer
.c-viewer-phone__picture
  position: absolute
  top: 0
  left: 0
  pointer-events: none

.c-viewer-phone__step
  position: absolute
  top: 50%
  transform: translateY(-50%)

.c-viewer-phone__step_prev
  left: space(1)

.c-viewer-phone__step_next
  right: space(1)
</style>
