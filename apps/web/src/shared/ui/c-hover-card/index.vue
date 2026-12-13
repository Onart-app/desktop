<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';

import {
  focusIsReturned,
  focusIsVisible,
  isEscape,
  isPhone,
  placeBy,
  scrollsTableDown,
} from '../../lib/index.ts';
import { LINE_PX } from '../c-image-stage/zoom.ts';
import { useFloatingLayer } from '../floating-layer.ts';
import { useHoverOpen } from '../hover-open.ts';

/**
 * `<c-hover-card :target="ring" label="RAM">…</c-hover-card>` — a card that opens by its `target` and holds a view of its own (the memory rings' card). It opens on a
 * pointer's rest (the tooltip's delay) or the keyboard's focus, stays while the pointer is on the target or the card (`useHoverOpen`: a grace
 * for crossing the gap), pins on a click (a second click on the target unpins and closes), and opens at once on a finger's tap. Esc, a press
 * outside it and the target, and the focus leaving close it; a window scroll or resize places it again. It stands under the target (over it on the phone, where a finger
 * covers what is under it) like a tooltip, its width the card cap. The slot is the card's own layout to its edges (hairlines across it). An element of the slot marked `data-hover-scroll`
 * scrolls inside the card: the owner gives it `overscroll-behavior: contain` so its end never scrolls the page under, and Shift with the wheel
 * (`memory.all-processes`, which the browser turns sideways) scrolls it down. The card is a floating layer (`useFloatingLayer`, no bottom sheet): a
 * layer it opens from inside (the memory window) counts a press on the card as its own, and the press outside is the layer's. `open` is the card's state.
 */
const props = defineProps<{
  /** The element the card belongs to; `null` until it has mounted. */
  target: HTMLElement | null;
  /** The card's accessible name. */
  label: string;
}>();

const open = defineModel<boolean>('open', { default: false });
const hover = useHoverOpen(open);

// the layer registers the card (one floating layer stack, the press outside, the root mark); the card places itself by `placeBy`
const { panel: card } = useFloatingLayer({
  shown: open,
  inline: () => false,
  anchorBox: () => null,
  anchorElement: () => props.target,
  align: () => 'start',
  widthFor: () => 0,
  close: () => {
    open.value = false;
  },
  opened: () => undefined,
  sheeted: false,
});
const x = ref(0);
const y = ref(0);
const placed = ref(false);
/** The card came from the keyboard's focus: leaving the focus closes it (a card the pointer pinned stays). */
let byFocus = false;
let resizer: ResizeObserver | undefined;

/** Puts the open card under its target (over it on the phone), inside the window. */
async function place(): Promise<void> {
  await nextTick();
  const el = card.value;
  if (props.target === null || el === null) {
    return;
  }
  const spot = placeBy(props.target, el, isPhone());
  x.value = spot.left;
  y.value = spot.top;
  placed.value = true;
}

const insideCard = (node: EventTarget | null): boolean =>
  node instanceof Node && card.value?.contains(node) === true;
const onTarget = (node: EventTarget | null): boolean =>
  node instanceof Node && props.target?.contains(node) === true;

function close(): void {
  open.value = false;
}

/** The keyboard's focus came onto the target: the card opens at once, as a tooltip does. */
function onFocusIn(event: Event): void {
  const el = event.target;
  if (!open.value && el instanceof Element && !focusIsReturned(el) && focusIsVisible(el)) {
    byFocus = true;
    open.value = true;
  }
}

/** The focus left the target for somewhere that is not the card: a card the focus opened goes. */
function onFocusOut(event: Event): void {
  const to = (event as FocusEvent).relatedTarget;
  if (byFocus && !insideCard(to) && !onTarget(to)) {
    close();
  }
}

/** Esc closes the card before whatever stands under it hears it. */
function onKey(event: KeyboardEvent): void {
  if (isEscape(event)) {
    event.preventDefault();
    event.stopPropagation();
    close();
  }
}

/** A scroll elsewhere moved the target under the card: it is placed again (the card's own scroll is none of this). */
function onScroll(event: Event): void {
  if (!insideCard(event.target)) {
    void place();
  }
}

function watchWindow(on: boolean): void {
  const method = on ? 'addEventListener' : 'removeEventListener';
  window[method]('keydown', onKey as EventListener, true);
  window[method]('scroll', onScroll, true);
  window[method]('resize', place);
}

/** Shift with the wheel over the card's scroller scrolls it down; the browser would turn the turn sideways. */
function onWheel(event: WheelEvent): void {
  const scroller =
    scrollsTableDown(event) && event.target instanceof Element
      ? event.target.closest<HTMLElement>('[data-hover-scroll]')
      : null;
  if (scroller === null) {
    return;
  }
  event.preventDefault();
  const turn = event.deltaY === 0 ? event.deltaX : event.deltaY;
  scroller.scrollTop += turn * (event.deltaMode === 1 ? LINE_PX : 1);
}

watch(open, (now) => {
  if (now) {
    placed.value = false;
    watchWindow(true);
    void place();
  } else {
    byFocus = false;
    placed.value = false;
    watchWindow(false);
    hover.closed();
  }
});

// the card grows or shrinks with its rows (Shift lists every process): it is placed again for its new height
watch(card, (el) => {
  resizer?.disconnect();
  if (el !== null && typeof ResizeObserver !== 'undefined') {
    resizer = new ResizeObserver(() => {
      void place();
    });
    resizer.observe(el);
  }
});

const POINTER_LISTENERS = [
  ['pointerenter', hover.enter],
  ['pointerleave', hover.leave],
  ['click', hover.press],
] as const;

watch(
  () => props.target,
  (next, previous) => {
    for (const [name, listener] of POINTER_LISTENERS) {
      previous?.removeEventListener(name, listener as EventListener);
      next?.addEventListener(name, listener as EventListener);
    }
    previous?.removeEventListener('focusin', onFocusIn);
    previous?.removeEventListener('focusout', onFocusOut);
    next?.addEventListener('focusin', onFocusIn);
    next?.addEventListener('focusout', onFocusOut);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  watchWindow(false);
  resizer?.disconnect();
  for (const [name, listener] of POINTER_LISTENERS) {
    props.target?.removeEventListener(name, listener as EventListener);
  }
  props.target?.removeEventListener('focusin', onFocusIn);
  props.target?.removeEventListener('focusout', onFocusOut);
});
</script>

<template>
  <teleport to="body">
    <div
      v-if="open"
      ref="card"
      class="c-hover-card"
      :class="{ 'c-hover-card_placed': placed }"
      role="dialog"
      :aria-label="label"
      data-hover-card
      :style="{ '--hover-card-x': x + 'px', '--hover-card-y': y + 'px' }"
      v-on="hover.onPanel"
      @wheel="onWheel"
    >
      <slot />
    </div>
  </teleport>
</template>

<style lang="sass" scoped>
// the card cap, or the screen less the phone's inset on each side where the screen is narrower: fixed, so a change of rows never moves its edges
$card-w: min(#{size(tooltip-card-w)}, calc(100vw - #{2 * space(2)}))

.c-hover-card
  position: fixed
  z-index: z(tooltip)
  app-region: no-drag
  -webkit-app-region: no-drag
  left: var(--hover-card-x)
  top: var(--hover-card-y)
  display: block
  width: $card-w
  padding: 0
  +squircle(sm)
  +surface(raised)
  box-shadow: shadow()
  opacity: 0
  +text(label, 1)

.c-hover-card_placed
  opacity: 1
  +transition(opacity)
</style>
