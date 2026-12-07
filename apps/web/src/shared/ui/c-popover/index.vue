<script setup lang="ts">
import { computed, watch } from 'vue';

import { isEscape, isTab, openedByPointer, restoreFocus, trapTab } from '../../lib/index.ts';
import { useFloatingLayer } from '../floating-layer.ts';

/**
 * `<c-popover v-model:open :anchor label>…</c-popover>` — the shared floating panel for content
 * that is more than a list of rows (the queue: a menu holds rows, a popover holds a
 * small view). It hangs under its `anchor`, lined up with the anchor's `align` edge, and flips above
 * when there is no room (`placeBelow`); it is never wider than the viewport and scrolls inside its
 * own `max-height`. On the phone it is a bottom sheet with a scrim (the `+sheet` mixin that
 * `c-menu` uses too). Esc closes it and gives focus back to the element that had it when the panel opened (the
 * gallery's tab-stop tile when that is gone, else the anchor; or runs `returnFocus`, when the owner knows a better
 * place), so the arrows and Space keep working where they were. Tab walks the controls inside and comes round at the ends,
 * it never closes the panel. A press outside closes
 * it and leaves focus where the press put it; a press on the anchor is the owner's (it toggles
 * `open`). On open, focus goes to the first element marked `data-popover-initial` (or `data-popover-initial-key`, for an opening by key only), else to the owner's keyed
 * root (`data-popover-keys`, which reads the panel's own keys), else to the panel itself. The slot gets `close`.
 * A window resize re-places it and closes it only when the
 * width crosses the phone breakpoint. `inline` draws it in place, always open (the showcase).
 */
const props = withDefaults(
  defineProps<{
    /** What the popover hangs from; null leaves it unplaced (hidden). */
    anchor?: HTMLElement | null;
    /** The accessible name of the panel. */
    label: string;
    /** Which anchor edge the panel lines up with. */
    align?: 'start' | 'end';
    /** The panel's width on a desktop, in px. */
    width?: number;
    /** Draw the panel in place, open, without floating. */
    inline?: boolean;
    /** Where focus goes when Esc closes the panel, instead of the element that had it before it opened. */
    returnFocus?: (() => void) | undefined;
    /** A selector for controls of the owner that act without closing the panel (a press on one is no outside press). */
    keep?: string | undefined;
  }>(),
  {
    anchor: null,
    align: 'end',
    width: 360,
    inline: false,
    returnFocus: undefined,
    keep: undefined,
  },
);

const open = defineModel<boolean>('open', { default: false });

defineSlots<{ default?: (props: { close: () => void }) => unknown }>();

const shown = computed(() => props.inline || open.value);
const {
  panel,
  scrim,
  sheet,
  ready,
  x,
  y,
  width: panelWidth,
  maxHeight,
  place,
} = useFloatingLayer({
  shown,
  inline: () => props.inline,
  anchorBox: () => props.anchor?.getBoundingClientRect() ?? null,
  anchorElement: () => props.anchor,
  align: () => props.align,
  keep: () => props.keep,
  widthFor: (_box, viewport) => Math.min(props.width, viewport.width),
  close: () => {
    close();
  },
  opened: () => {
    focusInitial();
  },
});

// what had focus when the panel opened: where Esc gives it back (read before the panel moves focus in)
let opener: Element | null = null;
watch(
  shown,
  (now) => {
    if (now) {
      opener = document.activeElement;
    }
  },
  { immediate: true, flush: 'sync' },
);

function close(giveBack = false): void {
  open.value = false;
  if (giveBack) {
    if (props.returnFocus === undefined) {
      restoreFocus(opener, props.anchor);
    } else {
      props.returnFocus();
    }
  }
}

function focusInitial(): void {
  // a row marked `data-popover-initial-key` takes the focus only for an opening by key: a press opens onto the panel, with no ring
  const first =
    panel.value?.querySelector<HTMLElement>(
      openedByPointer()
        ? '[data-popover-initial]'
        : '[data-popover-initial], [data-popover-initial-key]',
    ) ?? panel.value?.querySelector<HTMLElement>('[data-popover-keys]');
  (first ?? panel.value)?.focus({ preventScroll: true });
}

function onKeydown(event: KeyboardEvent): void {
  if (isEscape(event)) {
    event.preventDefault();
    event.stopPropagation();
    close(true);
  } else if (isTab(event)) {
    event.stopPropagation();
    trapTab(event, panel.value);
  }
}

// the anchor can arrive after the panel is asked to open (a template ref fills on mount)
watch(
  () => props.anchor,
  () => {
    if (shown.value && !sheet.value && !props.inline) {
      void place();
    }
  },
);

defineExpose({ focusInitial, place, dismiss: () => close(true) });
</script>

<template>
  <teleport to="body" :disabled="inline">
    <div v-if="shown && sheet" ref="scrim" class="c-popover__scrim" @click="close()" />
    <div
      v-if="shown"
      ref="panel"
      class="c-popover"
      :class="{
        'c-popover_sheet': sheet,
        'c-popover_ready': ready || inline,
        'c-popover_inline': inline,
      }"
      role="dialog"
      :aria-label="label"
      tabindex="-1"
      :style="{
        '--popover-x': x + 'px',
        '--popover-y': y + 'px',
        '--popover-w': (inline ? width : panelWidth) + 'px',
        '--popover-max-h': maxHeight > 0 ? maxHeight + 'px' : 'none',
      }"
      @keydown="onKeydown"
    >
      <slot :close="() => close(true)" />
    </div>
  </teleport>
</template>

<style lang="sass" scoped>
// A floating layer: it owns its position, which the script passes in as --popover-x / -y / -w /
// -max-h. Hidden until measured and placed, so it never flashes at the corner.
.c-popover
  +menu-surface
  position: fixed
  z-index: z(menu)
  app-region: no-drag
  -webkit-app-region: no-drag
  left: var(--popover-x)
  top: var(--popover-y)
  display: flex
  flex-direction: column
  width: var(--popover-w)
  max-width: 100%
  max-height: var(--popover-max-h)
  overflow: auto
  +custom-scroll
  visibility: hidden
  &:focus-visible
    outline: none

.c-popover_ready
  visibility: visible
  +animate(c-menu-in)

// the showcase draws the panel in place, not floating
.c-popover_inline
  position: static
  max-height: none

// the phone's bottom sheet: full width at the bottom, a scrim behind
.c-popover_sheet
  +sheet

.c-popover__scrim
  +sheet-scrim
  app-region: no-drag
  -webkit-app-region: no-drag
</style>
