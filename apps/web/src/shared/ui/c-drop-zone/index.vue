<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { readFrameDrag, registerDropTarget, useDragCount, useDragKind } from '../../lib/index.ts';
import CIcon from '../icons/c-icon/index.vue';

import type { DragKind } from '../../lib/index.ts';
import type { IconName } from '../icons/registry.ts';
import type { FrameId } from '@onart/contracts';

/**
 * `<c-drop-zone :accepts="['frame', 'file']" label="Додати в референси" sub="Зобр. 2" @frames="…" @files="…">`
 * wraps a part of the panel that frames or image files can be dropped on.
 * Its wrapper is a drop target of the pointer carry (`registerDropTarget`: `data-drop-target`
 * on the wrapper, which always exists, the overlay mounts only while `active`): frames carried by the pointer
 * are released onto it and emit `frames`, the cursor is the open hand over it. HTML5 drag events still serve files
 * from Explorer and the shell's OS drag coming back into the window. While a compatible drag is anywhere over the window, a labelled target covers the
 * wrapped content (a dashed hairline and a secondary label; a solid hairline, one surface step lighter and a primary label while the pointer is over it; never the accent); the drop emits the frame ids
 * (`frames`) or the dropped files (`files`, all of them: the owner refuses the ones it cannot take). The target is the only layer that
 * accepts the drop, so the content below never needs drag handlers. The target never grows past its zone: one line (label, a vertical hairline, `sub`), truncated, the zone's own height. A drag it does not accept shows
 * nothing and drops nothing. With `inset` the target keeps `space(3)` from the wrapper's edges (the
 * gallery's drop overlay, which would otherwise lie on the panels' hairlines).

 * With `sides` (two or more: a key, an icon, a label) the zone offers a choice while exactly one picture is carried (`useDragCount`:
 * the carry's frames, the shell's, or the files the browser lists before the drop): in place of the one target it lays the sides over the
 * zone, side by side, each as quiet as the single target (a dashed hairline, solid and primary under the pointer only), and a drop on
 * one emits `framesOn` / `filesOn` with its key instead of `frames` / `files`. More pictures, or no `sides`: the one target, as before. A drop
 * in the gap between the sides is nobody's. Each side is a drop target of the pointer carry in its own right (`registerDropTarget`), so the
 * carry's release finds the side it ends over. `edgeOf` aligns two sides with what lies under them (the references' two stacks): it is asked, with
 * the zone's element, as the sides appear, and answers where the second side begins in px from the zone's left edge; the first side then ends a
 * gap before it and the second takes the rest. A side too narrow for its icon and word on one line (`side-narrow`) stacks the icon over the word.
 * The default slot gets `active` (a compatible drag is on): a zone whose content would show through the target's gaps hides it by that, keeping its room.
 */
const props = defineProps<{
  accepts: readonly DragKind[];
  /** What the drop does, a short verb phrase. */
  label: string;
  /** A second, smaller line: where it lands. */
  sub?: string | undefined;
  /** The target sits `space(3)` inside the wrapper: a full-bleed dashed line would lie on the panels' hairlines. */
  inset?: boolean;
  /** The choice offered for one picture: the areas, left to right. Absent: the one target. */
  sides?: readonly { key: string; icon: IconName; label: string }[] | undefined;
  /** Where the second side begins, px from the zone's left edge, asked as the sides appear; absent (or undefined): the sides share the zone equally. */
  edgeOf?: ((zone: HTMLElement) => number | undefined) | undefined;
}>();

const emit = defineEmits<{
  /** `grabbed`: the frame a pointer carry started on (a target of one frame takes it); absent for a handed drag. */
  frames: [ids: FrameId[], grabbed?: FrameId | undefined];
  files: [files: File[]];
  /** Frames dropped on the side `key` (`sides`, one picture carried). */
  framesOn: [key: string, ids: FrameId[]];
  /** Files dropped on the side `key` (`sides`, one picture carried). */
  filesOn: [key: string, files: File[]];
}>();

const dragging = useDragKind();
const carried = useDragCount();
const root = ref<HTMLElement | null>(null);
/** The pointer carries frames over the zone (the registry), or an HTML5 drag (files, the shell's handed frames) is over its target. */
const carriedOver = ref(false);
const htmlOver = ref(false);
const over = computed(() => carriedOver.value || htmlOver.value);
const active = computed(() => dragging.value !== null && props.accepts.includes(dragging.value));
const offersChoice = computed(() => (props.sides?.length ?? 0) > 1);
/** The sides are drawn: a choice is offered, and one picture is carried. */
const split = computed(() => active.value && offersChoice.value && carried.value === 1);
/** Where the second side begins while the sides are drawn (`edgeOf`). */
const edge = ref<number | undefined>(undefined);
watch(
  split,
  (on) => {
    edge.value = on && root.value !== null ? props.edgeOf?.(root.value) : undefined;
  },
  { flush: 'sync' },
);
/** The key of the side the pointer carry, or an HTML5 drag, is over. */
const carriedSide = ref<string | null>(null);
const htmlSide = ref<string | null>(null);

/**
 * `v-side="key"`: the element is a drop target of the pointer carry for the side `key` while it stands (the sides mount only while a drag is
 * on, and the registry keeps no element past its unmount).
 */
const unregisterSide = new WeakMap<Element, () => void>();
const vSide = {
  mounted(el: HTMLElement, { value }: { value: string }): void {
    unregisterSide.set(
      el,
      registerDropTarget(el, {
        accepts: ['frame'],
        onFrames: (ids) => {
          emit('framesOn', value, ids);
        },
        onOver: (isOver) => {
          carriedSide.value = isOver
            ? value
            : carriedSide.value === value
              ? null
              : carriedSide.value;
        },
      }),
    );
  },
  unmounted(el: HTMLElement): void {
    unregisterSide.get(el)?.();
    unregisterSide.delete(el);
  },
};

let unregister: (() => void) | undefined;
onMounted(() => {
  if (root.value !== null) {
    unregister = registerDropTarget(root.value, {
      get accepts() {
        return props.accepts;
      },
      onFrames: (ids, grabbed) => {
        if (offersChoice.value && ids.length === 1) {
          // the gap between the sides is nobody's (the carry has already ended here, so `split` no longer holds: the frames' count does)
          return;
        }
        if (grabbed === undefined) {
          emit('frames', ids);
        } else {
          emit('frames', ids, grabbed);
        }
      },
      onOver: (value) => {
        carriedOver.value = value;
      },
    });
  }
});
onBeforeUnmount(() => {
  unregister?.();
});

function onOver(event: DragEvent): void {
  htmlOver.value = true;
  if (event.dataTransfer !== null) {
    event.dataTransfer.dropEffect = 'copy';
  }
}

/** What a drop emits: `framesOn` / `filesOn` when it landed on a side, `frames` / `files` on the one target. */
function onDrop(event: DragEvent, side?: string): void {
  htmlOver.value = false;
  htmlSide.value = null;
  const kind = dragging.value;
  if (kind === 'frame') {
    // an HTML5 drop of frames is the shell's OS drag coming back (a carry by the pointer drops through the registry)
    const ids = readFrameDrag();
    if (ids.length > 0) {
      if (side === undefined) {
        emit('frames', ids);
      } else {
        emit('framesOn', side, ids);
      }
    }
  } else if (kind === 'file') {
    // every dropped file, not only images: the owner refuses what it cannot take and says why (a PDF dropped on the
    // overlay that invited the drop must not vanish without a word)
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length > 0) {
      if (side === undefined) {
        emit('files', files);
      } else {
        emit('filesOn', side, files);
      }
    }
  }
}

/** The HTML5 drag left the side `key` (its `dragenter` on the next side comes first, so only its own leave clears). */
function leaveSide(key: string): void {
  if (htmlSide.value === key) {
    htmlSide.value = null;
  }
}
</script>

<template>
  <div ref="root" class="c-drop-zone">
    <slot :active="active" />
    <div
      v-if="split"
      class="c-drop-zone__sides"
      :class="{ 'c-drop-zone__sides_inset': inset }"
      :style="{ '--c-drop-zone-edge': edge === undefined ? undefined : `${String(edge)}px` }"
    >
      <div
        v-for="(side, at) in sides"
        :key="side.key"
        v-side="side.key"
        class="c-drop-zone__target c-drop-zone__target_side"
        :class="{
          'c-drop-zone__target_over': carriedSide === side.key || htmlSide === side.key,
          'c-drop-zone__target_edge': edge !== undefined && at === 0,
        }"
        :data-testid="`drop-side-${side.key}`"
        @dragenter.prevent="htmlSide = side.key"
        @dragover.prevent.stop="onOver"
        @dragleave="leaveSide(side.key)"
        @drop.prevent="onDrop($event, side.key)"
      >
        <span class="c-drop-zone__body">
          <c-icon class="c-drop-zone__icon" :name="side.icon" />
          <span class="c-drop-zone__label">{{ side.label }}</span>
        </span>
      </div>
    </div>
    <div
      v-else-if="active"
      class="c-drop-zone__target"
      :class="{ 'c-drop-zone__target_over': over, 'c-drop-zone__target_inset': inset }"
      @dragenter.prevent="htmlOver = true"
      @dragover.prevent.stop="onOver"
      @dragleave="htmlOver = false"
      @drop.prevent="onDrop"
    >
      <span class="c-drop-zone__label">{{ label }}</span>
      <span v-if="sub" class="c-drop-zone__sub">{{ sub }}</span>
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-drop-zone
  position: relative
  min-width: 0

// a zone marked `data-empty` (a label row and nothing in it) in a column with a `space(3)` gap is one row of that column: it takes the gap back
// on both sides, so the hairlines beside it stand against it (the column's first zone keeps the room above it)
.c-drop-zone[data-empty]
  margin-bottom: -(space(3))

.c-drop-zone[data-empty]:not(:first-child)
  margin-top: -(space(3))

// a drag-target overlay is one of the few resting surfaces the rules allow. It is quiet: raised on what it covers, a
// line one lift above its fill (dashed while the drag is elsewhere, solid under the pointer, where the drag layer lies over the surface), the label
// in the second step and the first only under the pointer; nothing is near-white at rest
.c-drop-zone__target
  position: absolute
  inset: 0
  z-index: z(raised)
  display: flex
  align-items: center
  justify-content: center
  gap: space(2)
  min-width: 0
  padding: 0 space(2)
  overflow: hidden
  border: size(hairline) dashed var(--control-hover)
  +squircle(sm)
  background: var(--control)
  text-align: center
  +transition(background-color)

.c-drop-zone__target_inset
  inset: space(3)

// the sides of a choice (one picture carried): side by side over the zone, each a quiet target of its own; the gap between them is nobody's
.c-drop-zone__sides
  --c-drop-zone-gap: #{space(2)}
  position: absolute
  inset: 0
  z-index: z(raised)
  display: flex
  gap: var(--c-drop-zone-gap)

.c-drop-zone__sides_inset
  inset: space(3)

.c-drop-zone__target_side
  position: relative
  inset: auto
  flex: 1 1 0
  z-index: auto
  // the area answers its own width (`container-below`): the lone base's is one circle wide
  container: drop-side / inline-size

// the side's icon and word: on one line, or the icon over the word where the area is too narrow for the line, so nothing is cut
.c-drop-zone__body
  display: flex
  align-items: center
  justify-content: center
  gap: space(2)
  min-width: 0
  max-width: 100%
  +container-below(drop-side, side-narrow)
    flex-direction: column
    gap: 0

// the first side ends a gap before the edge the second begins at (`edgeOf`): the sides lie over the stacks under them
.c-drop-zone__target_edge
  --c-drop-zone-first: calc(var(--c-drop-zone-edge) - var(--c-drop-zone-gap))
  flex: none
  width: var(--c-drop-zone-first)

// the side's icon follows the label's tone: secondary at rest, primary under the pointer; it never takes the pointer
.c-drop-zone__icon
  flex: none
  pointer-events: none
  +tone(2, icon)
  +transition(color)

.c-drop-zone__target_over .c-drop-zone__icon
  +tone(1, icon)

.c-drop-zone__target_over
  border-style: solid
  +state-layer(drag)

.c-drop-zone__target_over .c-drop-zone__label
  +tone(1)

.c-drop-zone__label
  min-width: 0
  pointer-events: none
  +text(value, 2)
  +truncate
  +transition(color)

// the second part follows the label on the same line, after a vertical hairline
.c-drop-zone__sub
  flex: none
  padding-left: space(2)
  border-left: size(hairline) solid var(--control-hover)
  pointer-events: none
  +text(label)
</style>
