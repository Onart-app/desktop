<script setup lang="ts">
import { computed, ref } from 'vue';

import { CColorTile, CTooltip } from '../../../shared/ui/index.ts';
import { workspaceName } from '../../../shared/lib/index.ts';
import { workspaceMark } from '../look.ts';

import type { Workspace } from '@onart/contracts';

/**
 * `<c-workspace-mark :workspace :open :lit />` — the workspace's mark as a control: its tile (`c-color-tile`:
 * the colour, the glyph black), the name as its tooltip (`label` where the name stands beside it: the head's mark says «Налаштування простору»); a click says `press` (the owner opens the settings popover, `c-workspace-look`,
 * anchored to the mark, which stands `aria-expanded` while it is open). It is a 32 px box holding the 24 px tile (44 px on the phone, a touch
 * target), one row and one height with the toggle and the name beside it (ui-look): the hover, pressed and focus ring are drawn on the box, the tile centred in it. It
 * stands before the name in the panel's head and on the collapsed panel's rail; the owner places it. The anonymous session has no mark of
 * this kind: its head draws its own tile (`c-session-head`). On the collapsed panel it takes frames dropped on the workspace (`lit` while they are over it).
 */
const props = defineProps<{
  workspace: Pick<Workspace, 'name' | 'kind' | 'icon' | 'color'>;
  /** Frames carried by the pointer are over the mark (a drop target, the collapsed panel's): it is lit like an open one, as a project row is. */
  lit?: boolean;
  /** The settings popover of this mark is open. */
  open?: boolean;
  /** Its accessible name and tooltip when it is not the workspace's name: in the panel's head, where the name stands beside it, it says what the click does. */
  label?: string | undefined;
}>();
const emit = defineEmits<{
  /** The mark was pressed: open the settings popover. */
  press: [];
}>();

const mark = computed(() => workspaceMark(props.workspace));
const name = computed(() => props.label ?? workspaceName(props.workspace));
const root = ref<HTMLElement | null>(null);

defineExpose({
  /** The element the popover hangs from. */
  el: root,
});
</script>

<template>
  <button
    ref="root"
    class="c-workspace-mark"
    :class="{ 'c-workspace-mark_lit': lit === true }"
    type="button"
    :aria-label="name"
    aria-haspopup="dialog"
    :aria-expanded="open === true"
    @click="emit('press')"
  >
    <c-color-tile :color="mark.hue" :icon="mark.icon" />
    <c-tooltip :target="root" :text="name" />
  </button>
</template>

<style lang="sass" scoped>
// the box of the toggle beside it: the head's one height (a finger's target on the phone is the layer round it), the tile centred; the squircle's hover layer, the control's fill
// while its popover is open, the focus ring on the box
.c-workspace-mark
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  width: row-h(icon-btn)
  height: row-h(icon-btn)
  +touch-layer
  cursor: pointer
  +squircle(sm)
  +transition(background-color)
  &:focus-visible
    +focus-ring()
  +hover-layer
  &_lit
    +state-layer(drag)
  // open: the lit fill of the surface it stands on (the panel's head, or the collapsed panel's rail on the gallery)
  &[aria-expanded='true']
    +lit
  +can-hover
    &_lit:hover
      background: none
      +state-layer(drag)
</style>
