<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { assetFileUrl, frameFileUrl } from '../../../shared/lib/index.ts';
import { CRefCircles } from '../../../shared/ui/index.ts';
import { MASK_CIRCLE } from '../../../entities/frame/index.ts';
import { imagesLabel } from '../frame-info.ts';

import type { ReferenceCircle } from '../frame-info.ts';
import type { StackedReferences } from '../use-references.ts';
import type { RefCircleItem } from '../../../shared/ui/index.ts';
import type { FrameId } from '@onart/contracts';

/**
 * `<c-preview-refs :view @open @view />` — the value of the info panel's «Референси» row: the shared round
 * thumbnails (`c-ref-circles`) in two stacks, no count: the base's (the frame's «База», the parent, and, for a frame made by
 * painting an area, the area as a black-and-white circle over it, its own picture when this page painted it) and the references'. The tooltip says who it is
 * («База» over the file's name, «Референс 2») and what a click does. A click on the base asks the viewer to open that frame
 * (`open`: the viewer shows it, or — when it is another version of the same card — makes it the main one); a click on a reference
 * asks for the light viewer over the references that have a picture (`view`: their ids and the
 * index of the one clicked). A circle with no picture to open (an uploaded file) is a plain circle with the image icon; a frame in the trash or erased is a gone circle (the dimmed icon, «Видалено» in the tooltip) that opens nothing.
 */
const props = defineProps<{
  view: StackedReferences;
}>();
const emit = defineEmits<{
  /** The base was picked. */
  open: [id: FrameId];
  /** A reference was picked: the ids of all the references that can be shown, and the index of this one among them. */
  view: [ids: FrameId[], index: number];
}>();

/** A frame's preview, or an imported picture's own file (an uploaded one, or a frame of another project that followed in as an asset). */
function circleSrc(circle: ReferenceCircle): string | undefined {
  if (circle.frameId !== undefined) {
    return frameFileUrl(circle.frameId, { w: 256 });
  }
  return circle.assetId === undefined ? undefined : assetFileUrl(circle.assetId);
}

const items = computed<RefCircleItem[]>(() => [
  ...props.view.circles.map((circle) => ({
    key: circle.key,
    src: circleSrc(circle),
    hint: circle.hint,
    base: circle.parent,
    plain: circle.frameId === undefined,
    gone: circle.gone,
  })),
  ...(props.view.mask === null
    ? []
    : [
        {
          key: MASK_CIRCLE,
          mask: true,
          plain: true,
          src: props.view.mask.src,
          hint: w().common.area,
        },
      ]),
]);

/** The ids of the references the light viewer can show, in the row's order. */
function shown(): FrameId[] {
  return props.view.circles.flatMap((circle) =>
    !circle.parent && !circle.gone && circle.frameId !== undefined ? [circle.frameId] : [],
  );
}

function pick(key: string): void {
  const circle = props.view.circles.find((one) => one.key === key);
  if (circle?.frameId === undefined || circle.gone) {
    return;
  }
  if (circle.parent) {
    emit('open', circle.frameId);
  } else {
    const ids = shown();
    emit('view', ids, ids.indexOf(circle.frameId));
  }
}
</script>

<template>
  <c-ref-circles
    small
    class="c-preview-refs"
    :items="items"
    :aria-label="imagesLabel(view.count)"
    data-testid="preview-refs"
    @pick="pick"
  />
</template>
