<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CIconButton, CSegmented } from '../../../shared/ui/index.ts';
import CPreviewAreaCount from '../c-preview-area-count/index.vue';
import CPreviewAreaKinds from '../c-preview-area-kinds/index.vue';
import CPreviewAreaLeave from '../c-preview-area-leave/index.vue';
import CPreviewAreaSize from '../c-preview-area-size/index.vue';

import type { AreaTool } from '../mask-keys.ts';
import type { AreaMode } from '../use-area-mode.ts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/**
 * `<c-preview-area-tools :area [stacked] />` — the tools of the viewer's area mode, in the viewer's one floating bar (the versions' place, bottom
 * centre over the picture): a brush | eraser | hand | boxes well (the brush and the eraser stand only where the panel's model repaints an area, the boxes where a mode of it takes layout boxes, and then the tip's size gives its place to the count of boxes; it lights the tool in force: Alt held turns the brush the other way, Space or the wheel's
 * button held makes it the hand), the kind toggle (`c-preview-area-kinds`: the areas to edit or to detail), the tip's size (`c-preview-area-size`), «Скасувати» and «Повернути» for the steps (the
 * action history's: they press it as Ctrl+Z and Ctrl+Y do, ↶ stopping at the visit's first row) and «Прибрати виділення»; then, a group of its own,
 * ✓ «Застосувати» and ✗ «Скасувати» (`c-preview-area-leave`).
 * Every item stands in the row's one height (36). The phone's `stacked` leaves the kind toggle, the size and the ✓ ✗ group out and makes the items
 * a finger's targets: they stand in the phone's bottom row instead (`c-preview-area-foot`), where the bar has no room for them. The keys are `maskKeyOf`'s and the journal's
 * (the tooltips draw them from the list). It reads and drives the mode (`use-area-mode.ts`), which does the rest.
 */
const props = defineProps<{
  area: AreaMode;
  /** The size is not in the row (the phone). */
  stacked?: boolean;
}>();
const { tool, inForce, canUndo, canRedo, empty, canPaint, boxLimit, sizing } = props.area;

/** The tooltip of a tool: its name with its key, and what the held Alt makes of it. */
const hintOf = (name: string, turned: string): string =>
  t().area.invertHint({ name, keys: shortcutKeys('mask.invert'), turned });

/** The brush and the eraser, where the panel's model repaints an area. */
const PAINTING = computed(
  () =>
    [
      {
        value: 'brush',
        icon: 'mask-brush',
        title: t().area.brush,
        hint: hintOf(t().area.brush, t().area.turnedEraser),
        kbd: shortcutKeys('mask.brush'),
      },
      {
        value: 'eraser',
        icon: 'mask-eraser',
        title: t().area.eraser,
        hint: hintOf(t().area.eraser, t().area.turnedBrush),
        kbd: shortcutKeys('mask.eraser'),
      },
    ] as const,
);

/** The tools of the well, in the bar's order: the brush and the eraser (a model that paints), the hand, then the boxes (a model that takes them). */
const TOOLS = computed(() => [
  ...(canPaint.value ? PAINTING.value : []),
  {
    value: 'hand',
    icon: 'hand',
    title: t().area.hand,
    hint: t().area.handHint(shortcutKeys('mask.pan')),
    kbd: shortcutKeys('mask.hand'),
  } as const,
  ...(boxLimit.value > 0
    ? [{ value: 'boxes', icon: 'layout-boxes', title: t().area.boxes } as const]
    : []),
]);

/** The tools of the well by name: a press on it chooses that one. */
const CHOICES: Readonly<Record<string, AreaTool>> = {
  brush: 'brush',
  eraser: 'eraser',
  hand: 'hand',
  boxes: 'boxes',
};

/** A press on the well: the tool it names. */
function pick(value: string): void {
  tool.value = CHOICES[value] ?? 'brush';
}
</script>

<template>
  <div
    class="c-preview-area-tools"
    :class="{ 'c-preview-area-tools_stacked': stacked }"
    data-testid="area-tools"
  >
    <c-segmented
      :model-value="inForce"
      :label="t().area.tools"
      :options="TOOLS"
      data-testid="area-tools-well"
      @pick="pick"
    />
    <c-preview-area-kinds v-if="!stacked && canPaint" :area="area" />
    <c-preview-area-size
      v-if="!stacked && sizing"
      class="c-preview-area-tools__size"
      :area="area"
    />
    <c-preview-area-count v-else-if="!stacked" :area="area" />
    <template v-if="canPaint">
      <c-icon-button
        icon="revert"
        :label="w().common.undoAct"
        :kbd="shortcutKeys('window.act-undo')"
        :disabled="!canUndo"
        data-testid="area-undo"
        @click="area.undo"
      />
      <c-icon-button
        icon="redo"
        :label="t().area.redo"
        :kbd="shortcutKeys('window.act-redo')"
        :disabled="!canRedo"
        data-testid="area-redo"
        @click="area.redo"
      />
      <c-icon-button
        icon="clear"
        :label="t().area.removeSelection"
        :disabled="empty"
        data-testid="area-clear"
        @click="area.clear"
      />
    </template>
    <c-preview-area-leave v-if="!stacked" class="c-preview-area-tools__leave" :area="area" />
  </div>
</template>

<style lang="sass" scoped>
// one row of the standard height: the well, the slider and the buttons all read it; the bar around it hugs the row, with the same 8 px
// on every side (the bar's own 4 px and this row's 4 px at the sides, 8 px above and below)
.c-preview-area-tools
  +row(slider)
  display: flex
  gap: space(1)
  min-width: 0
  padding: size(area-bar-pad) space(1)

// a finger: the items are 48 px targets (the buttons keep theirs), the row as high
.c-preview-area-tools_stacked
  --row-h: #{size(touch-target)}

// the size is the slider's regular width where the bar has room (the bar is as wide as its content, so the width is set, not a flex basis, which
// a max-content bar reads as the floor) and shrinks to its floor as the stage narrows
.c-preview-area-tools__size
  flex: 0 1 auto
  width: size(slider-compact-w)
  min-width: size(slider-compact-min-w)

// ✓ and ✗ are a group of their own: the wider gap between groups (12 px with the row's 4) sets them apart from the editing tools, as the comparison's vote groups stand apart
.c-preview-area-tools__leave
  margin-left: space(2)
</style>
