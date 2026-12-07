<script setup lang="ts">
import { computed, ref, useSlots } from 'vue';

import { useDropTarget, useMenuAsk } from '../../../shared/lib/index.ts';
import { CNavRow } from '../../../shared/ui/index.ts';
import { useFrameCount } from '../queries.ts';

import type { FrameId } from '@onart/contracts';
import type { ComponentPublicInstance } from 'vue';
import type { FrameCountFilter } from '../queries.ts';
import type { PressPoint } from '../../../shared/lib/index.ts';
import type { IconName } from '../../../shared/ui/index.ts';

/** Where a keyboard-opened menu hangs from the row: this far from its left edge, at its bottom. */
const KEYBOARD_INSET = 16;

/**
 * `<c-project-row icon="project" label="Банер" :count="project.frames" current @menu="…" />` (the foot's rows:
 * `:count-of="{ favorite: true }"`) — a `c-nav-row` of
 * the left panel that adds the frame count: a project's comes in as `count` (from `projects.list`), the
 * views' («Обране», «Кошик») is read from `frames.list` for `countOf` and stays out while it loads. Everything else (the current tint, `quiet`, `busy`, the slot that turns the row into a box
 * around the inline name field) is the nav row's. With content the default slot gets the count (`{ count }`, a ready word
 * or null) so the name field can keep it beside the name. The parent mixes its placement on.
 * The row asks for its context menu (not while it holds the name field, which keeps the right click and the
 * system's touch menu for its own text): `menu` carries the point of a right click, of the keyboard's menu key
 * (the row's bottom-left, since that event has no position) or of a finger resting on the row (`byTouch`). The
 * right click never shows the browser's own menu. `click` is the row's press, not a long press's lifted finger.
 * Rows made without a `menu` listener («Нова колекція», «Обране», «Кошик») simply have none.
 * An empty row says no count: `0` is left out, so a row with nothing in it is the bare name; the slot is
 * trailing, so nothing moves when the count comes. `menuOpen` is the row whose menu or sheet is open: it keeps the
 * drag layer until the menu closes, so it stays clear which row the menu is for. With `takesFrames` the row takes frames carried by
 * the pointer or handed back by the shell's OS drag (`useDropTarget`): it is lit the same way while they are over it and `frames` carries
 * their ids on release.
 */
const props = withDefaults(
  defineProps<{
    icon: IconName;
    label: string;
    /** What to count with a `frames.list` page («Обране», «Кошик»); omit for a row with no count. */
    countOf?: FrameCountFilter | undefined;
    /** The count itself, when the row's owner has it (a project's, from `projects.list`): it wins over `countOf`. */
    count?: number | undefined;
    current?: boolean;
    quiet?: boolean;
    /** A call works on this project (it is being deleted): the name breathes. */
    busy?: boolean;
    /** The row's tooltip (the nav row's `hint`). */
    hint?: string | undefined;
    /** The row's menu or sheet is open: the row stays tinted while it is. */
    menuOpen?: boolean;
    /** Carried frames may be released on the row now. */
    takesFrames?: boolean;
  }>(),
  {
    countOf: undefined,
    count: undefined,
    current: false,
    quiet: false,
    busy: false,
    hint: undefined,
    menuOpen: false,
    takesFrames: false,
  },
);

const emit = defineEmits<{
  /** The row was pressed. */
  click: [event: MouseEvent];
  /** The context menu was asked for, at this point of the screen, by a finger or not. */
  menu: [point: PressPoint, byTouch: boolean];
  /** Frames carried by the pointer were released on the row (`takesFrames`). */
  frames: [ids: FrameId[]];
}>();

const navRow = ref<ComponentPublicInstance | null>(null);
const dropOver = useDropTarget(() => navRow.value?.$el as Element | null | undefined, {
  onFrames: (ids) => {
    emit('frames', ids);
  },
  enabled: () => props.takesFrames,
});

const slots = useSlots();
const loaded = useFrameCount(() => props.countOf ?? null);
/** The count the row shows: none while it loads and none for `0`. */
const count = computed(() => {
  const shown = props.count === undefined ? loaded.value : String(props.count);
  return shown === '0' ? null : shown;
});
// a right click, the menu key or a finger resting on the row asks for the menu (`shared/lib/use-menu-ask.ts`)
const menuAsk = useMenuAsk((point, byTouch) => {
  emit('menu', point, byTouch);
}, KEYBOARD_INSET);
// (a row that holds the name field leaves the right click and the touch menu to the field's own text menu)
function onClick(event: MouseEvent): void {
  if (!menuAsk.press.consume()) {
    emit('click', event);
  }
}
</script>

<template>
  <c-nav-row
    ref="navRow"
    class="c-project-row"
    :class="{
      'c-project-row_rest': slots.default === undefined,
      'c-project-row_menu': menuOpen || dropOver,
    }"
    :icon="icon"
    :label="label"
    :count="count || undefined"
    :current="current"
    :quiet="quiet"
    :busy="busy"
    :hint="hint"
    :no-long-press="slots.default === undefined"
    @click="onClick"
    @contextmenu="slots.default === undefined ? menuAsk.onContextMenu($event) : undefined"
    @pointerdown="slots.default === undefined ? menuAsk.press.start($event) : undefined"
    @pointermove="slots.default === undefined ? menuAsk.press.move($event) : undefined"
    @pointerup="menuAsk.press.end"
    @pointercancel="menuAsk.press.end"
  >
    <template v-if="slots.default !== undefined" #default><slot :count="count" /></template>
  </c-nav-row>
</template>

<style lang="sass" scoped>
// a finger resting on the row opens the menu: no text selection or callout from the system (not while the row
// holds the name field: Safari would not let one type in it)
.c-project-row_rest
  user-select: none
  -webkit-touch-callout: none

// the row a menu or a sheet is open for (or that frames are dragged over) stays lit by the drag layer, over the current surface and the hover
// layer (two classes beat the nav row's one)
.c-project-row.c-project-row_menu
  +state-layer(drag)
  +can-hover
    &:hover
      +state-layer(drag)
</style>
