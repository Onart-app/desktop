<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { trackPress } from '../../../shared/lib/index.ts';
import { CDragBadge, CSegmented } from '../../../shared/ui/index.ts';

import type { IconName, MaskKind } from '../../../shared/ui/index.ts';
import type { AreaMode } from '../use-area-mode.ts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/**
 * `<c-preview-area-kinds :area />` — the kind toggle of the viewer's area mode, beside the brush, the eraser and the hand in the floating bar:
 * three icons, «Видалити» (the object goes, the background continues), «Виправити» (the area is redrawn right, or as the prompt says) and
 * «Деталізувати» (the area is redrawn at full size), no text, each with its tooltip. A
 * press chooses the kind the brush paints. Dragged from the toggle and dropped on a painted area, an icon turns that area into its kind and
 * touches no pixel (`area.retag`); the carry is the one press-and-drag the app has (`trackPress`), so a finger drags it as a mouse does.
 */
const props = defineProps<{ area: AreaMode }>();
const { kind } = props.area;

/** What each kind is: its icon and its tooltip (the name, and what a drop does). */
const KINDS: readonly { value: MaskKind; icon: IconName; name: () => string }[] = [
  { value: 'remove', icon: 'trash', name: () => t().area.kindRemove },
  { value: 'edit', icon: 'edit-area', name: () => t().area.kindEdit },
  { value: 'detail', icon: 'detail', name: () => t().area.kindDetail },
];

const OPTIONS = computed(() =>
  KINDS.map(({ value, icon, name }) => ({
    value,
    icon,
    title: name(),
    hint: t().area.kindHint({ name: name() }),
  })),
);

const root = ref<HTMLElement | null>(null);
/** The icon being carried and where the pointer is, in the window's px. */
const carried = ref<{ kind: MaskKind; x: number; y: number } | null>(null);

/** The kind of the toggle's item a press landed on. */
function kindOfPress(event: PointerEvent): MaskKind | undefined {
  const items = [...(root.value?.querySelectorAll('button') ?? [])];
  const index = items.findIndex((item) => item.contains(event.target as Node));
  return KINDS[index]?.value;
}

/** A press on an icon: past the slop it is a carry; its release over the picture drops the kind on the area under it. */
function onDown(event: PointerEvent): void {
  const picked = kindOfPress(event);
  if (picked === undefined || (event.pointerType === 'mouse' && event.button !== 0)) {
    return;
  }
  trackPress(event, {
    onMove: (move) => {
      carried.value = { kind: picked, x: move.clientX, y: move.clientY };
    },
    onEnd: ({ how, moved, event: ended }) => {
      carried.value = null;
      if (moved && how === 'up' && ended !== undefined) {
        props.area.retag(ended, picked);
      }
    },
  });
}

/** A press on the toggle (no carry): the kind the brush paints. */
function pick(value: string): void {
  kind.value = KINDS.find((one) => one.value === value)?.value ?? 'edit';
}

/** The icon the carry shows. */
const carriedIcon = computed(() => KINDS.find((one) => one.value === carried.value?.kind)?.icon);
</script>

<template>
  <div ref="root" class="c-preview-area-kinds" data-testid="area-kinds" @pointerdown="onDown">
    <c-segmented
      :model-value="kind"
      :label="t().area.kinds"
      :options="OPTIONS"
      data-testid="area-kinds-well"
      @pick="pick"
    />
    <teleport to="body">
      <div
        v-if="carried !== null && carriedIcon !== undefined"
        class="c-preview-area-kinds__carry"
        :style="{ '--drag-x': `${carried.x}px`, '--drag-y': `${carried.y}px` }"
        data-testid="area-kinds-carry"
      >
        <c-drag-badge :icon="carriedIcon" />
      </div>
    </teleport>
  </div>
</template>

<style lang="sass" scoped>
// a finger's press on an icon is a carry, not a scroll
.c-preview-area-kinds
  display: flex
  touch-action: none

// the carry stands where the frames' does: its square corner at the pointer
.c-preview-area-kinds__carry
  position: fixed
  top: 0
  left: 0
  z-index: z(drag)
  transform: translate(var(--drag-x), var(--drag-y)) translate(-100%, -100%)
  pointer-events: none
</style>
