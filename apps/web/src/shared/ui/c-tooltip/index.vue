<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';

import {
  focusIsReturned,
  focusIsVisible,
  isPhone,
  placeTooltip,
  useLongPress,
} from '../../lib/index.ts';
import CKbd from '../c-kbd/index.vue';
import {
  afterPointerMoves,
  claimTooltip,
  menuCoversTarget,
  noteTooltipClosed,
  pointerIsStill,
  releaseTooltip,
  TOUCH_HINT_MS,
  tooltipDelay,
} from './hover-state.ts';
import type { Keycaps } from '../../lib/index.ts';

/**
 * `<c-tooltip :target="button" text="Копіювати" kbd="Ctrl+C" />` — the hint of an icon-only
 * control: its action and its shortcut, never a paragraph. It watches its `target` element (the
 * control puts the tooltip inside itself and passes its own ref), appears ~400 ms after the
 * pointer settles (at once if another tooltip closed a moment ago) and after keyboard focus,
 * and hides on press, key (a bare Shift is none), scroll and leave. It renders only the floating bubble, so it takes
 * no room and never wraps its control. A text that turns empty while the hint is up (or armed) takes it down: a surface with a
 * control of its own inside (a row and its button) hands the hint to the control by emptying the row's. `lines` clamps a long text (a user's comment) to that many lines. The bubble is placed again when `text` changes while it is up (a tile's hint when Shift shows the whole prompt). A touch never hovers one open.
 * A default slot replaces the text with content of its own, laid out in a row (a switch's modes split by hairlines, the
 * current one lit); `text` stays the summary that turns the hint on (an empty one shows nothing).
 * A pointer that has not moved since the last key press arms nothing until it moves (a list opened by a key put the target under a resting pointer); keyboard focus arms at once, except focus a closing layer gave back (Esc on a popover returns it to the button that had it). A phone-sized window never draws keycaps.
 * Touch has no hover: a long press of a finger on the target (`useLongPress`, its time and slop) shows the same bubble without the keycaps, over the target and not under the finger (a phone has no
 * keys), the lift takes it down after `TOUCH_HINT_MS`, and that press's `click` never reaches the control (the long press's release guard); a short tap does what it did.
 * `tap`: a finger's touch opens the bubble at once (no long press) and the lift takes it down after `TOUCH_HINT_MS`.
 * `no-long-press`: the target's long press has a job of its own (a tile selects, a row opens its menu): it shows no hint for a finger.
 * `keep-on-press`: a press on the control does not hide the hint (the switch's hint then shows the new mode).
 * `card`: the slot is a card with a layout of its own (a tile's hint: the name, hairlines across the bubble, a row of cells, the prompt); the bubble keeps no padding and takes the card cap.
 */
const props = defineProps<{
  /** The element the hint belongs to; `null` until the control has mounted. */
  target: HTMLElement | null;
  /** The action, a short verb phrase. An empty text shows nothing. */
  text: string;
  /** The shortcut, drawn as keycaps beside the text. */
  kbd?: Keycaps | undefined;
  /** Cut a long text at this many lines with «…» (a comment shown on a tile); without it the text wraps in full. */
  lines?: number | undefined;
  /** A press on the control keeps the hint open (a switch whose hint shows the mode the press just set). */
  keepOnPress?: boolean | undefined;
  /** The element whose keyboard focus (`:focus-visible`) arms the hint instead of `target` (a tile: the pointer listens on a layer under its buttons, the focus sits on the tile). */
  focusHost?: HTMLElement | null | undefined;
  /** Open over the target instead of under it (a button with another under it: the tile's apply-parameters over the dislike). */
  above?: boolean | undefined;
  /** The target's long press has a job of its own: a finger's long press shows no hint (the hover of a mouse is unchanged). */
  noLongPress?: boolean | undefined;
  /** The default slot is a card with a layout of its own (rows split by hairlines that reach the bubble's edges): no padding, the wider cap. */
  card?: boolean | undefined;
  /** A finger's tap opens the hint at once, with no long press (a mark that holds a fact a phone could not hover to read). */
  tap?: boolean | undefined;
}>();

const visible = ref(false);
/** The open bubble came from a finger's long press, or the window is phone-sized: it has no keycaps (a phone has no keys). */
const byTouch = ref(false);
/** The open bubble came from a finger resting on the target: it stands over the target, never under it where the hand is. */
const byFinger = ref(false);
const placed = ref(false);
const x = ref(0);
const y = ref(0);
const bubble = ref<HTMLElement | null>(null);
let timer = 0;
let liftTimer = 0;
let stopWaiting: (() => void) | undefined;

async function show(touch: boolean): Promise<void> {
  if (menuCoversTarget(props.target)) {
    hide();
    return;
  }
  byTouch.value = touch || isPhone();
  byFinger.value = touch;
  claimTooltip(hide);
  visible.value = true;
  watchWindow(true);
  placed.value = false;
  await place();
}

/** Puts the open bubble beside its target, keeping it inside the window. */
async function place(): Promise<void> {
  await nextTick();
  const el = bubble.value;
  if (props.target === null || el === null) {
    return;
  }
  const spot = placeTooltip(
    props.target.getBoundingClientRect(),
    { width: el.offsetWidth, height: el.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
    props.above === true || byFinger.value,
  );
  x.value = spot.left;
  y.value = spot.top;
  placed.value = true;
}

// a finger resting on the target (a mouse never long-presses): the bubble opens where the finger rests
const press = useLongPress(() => {
  if (props.text !== '') {
    void show(true);
  }
});

function hide(): void {
  clearTimeout(timer);
  timer = 0;
  clearTimeout(liftTimer);
  liftTimer = 0;
  press.end();
  stopWaiting?.();
  stopWaiting = undefined;
  if (visible.value) {
    noteTooltipClosed();
    releaseTooltip(hide);
  }
  visible.value = false;
  watchWindow(false);
}

function arm(event: Event): void {
  const touch = (event as PointerEvent).pointerType === 'touch';
  if (touch || visible.value || timer !== 0 || props.text === '') {
    return;
  }
  watchWindow(true);
  timer = window.setTimeout(() => {
    timer = 0;
    void show(false);
  }, tooltipDelay());
}

/**
 * The pointer came over the target. If it has not moved since the last key press (a list the key opened put the target under
 * it) the hint waits for the pointer's first move; a moving pointer says «move» right after «over», so it loses nothing.
 */
function onOver(event: Event): void {
  if ((event as PointerEvent).pointerType === 'touch' || stopWaiting !== undefined) {
    return;
  }
  if (pointerIsStill()) {
    stopWaiting = afterPointerMoves(() => {
      stopWaiting = undefined;
      arm(event);
    });
    return;
  }
  arm(event);
}

function onFocusIn(event: Event): void {
  const el = event.target;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    return;
  }
  // a layer that closed gave the focus back: nobody tabbed here, so no hint
  if (el instanceof Element && !focusIsReturned(el) && focusIsVisible(el)) {
    arm(event);
  }
}

function onLeave(event: Event): void {
  const to = (event as PointerEvent).relatedTarget;
  // a finger's pointer leaves the moment it lifts: the lift's own timer takes the hint of a long press down
  if ((event as PointerEvent).pointerType === 'touch') {
    return;
  }
  if (!(to instanceof Node && props.target?.contains(to) === true)) {
    hide();
  }
}

/** A press hides the hint, unless the control asked to keep it (`keepOnPress`); a finger's press also starts the wait for a long one. */
function onPress(event: Event): void {
  if (props.keepOnPress !== true) {
    hide();
  }
  const down = event as PointerEvent;
  if (down.pointerType === 'touch' && props.noLongPress !== true && props.text !== '') {
    if (props.tap === true) {
      void show(true);
    } else {
      press.start(down);
    }
    // the lift is heard on the window: a control that captures the pointer (a slider) takes the finger's events from its target
    trackLift(true);
  }
}

/** Listens for the lift of the finger that is down on the target (only while one is: the window does not hear every tooltip). */
function trackLift(on: boolean): void {
  for (const name of ['pointerup', 'pointercancel']) {
    if (on) {
      window.addEventListener(name, onLift, true);
    } else {
      window.removeEventListener(name, onLift, true);
    }
  }
}

/** The finger lifted or the press was cancelled: a hint a long press opened goes after a moment. */
function onLift(): void {
  trackLift(false);
  press.end();
  if (visible.value && byTouch.value) {
    clearTimeout(liftTimer);
    liftTimer = window.setTimeout(hide, TOUCH_HINT_MS);
  }
}

/** A key hides the hint, but a bare Shift presses nothing: it is held to read more (a tile's hint then shows its whole prompt). */
function onKey(event: Event): void {
  if ((event as KeyboardEvent).key !== 'Shift') {
    hide();
  }
}

type Listeners = readonly [string, (event: Event) => void][];

const KEY_LISTENERS: Listeners = [
  ['focusin', onFocusIn],
  ['focusout', hide],
  ['keydown', onKey],
];
const POINTER_LISTENERS: Listeners = [
  ['pointerover', onOver],
  ['pointerout', onLeave],
  ['pointerdown', onPress],
  [
    'pointermove',
    (event) => {
      press.move(event as PointerEvent);
    },
  ],
];

function bind(listeners: Listeners, next: HTMLElement | null, previous?: HTMLElement | null): void {
  for (const [name, listener] of listeners) {
    previous?.removeEventListener(name, listener);
    next?.addEventListener(name, listener);
  }
}

watch(
  () => props.text,
  (text) => {
    if (text === '') {
      hide();
    }
  },
);

// a hint that changes while it is up (a tile's hint when Shift shows the whole prompt) is placed again for its new size
watch(
  () => props.text,
  () => {
    if (visible.value) {
      void place();
    }
  },
);

// the pointer is heard on the target; the keyboard on the focus host, which is the target unless given
watch(
  () => props.target,
  (next, previous) => {
    bind(POINTER_LISTENERS, next, previous);
  },
  { immediate: true },
);
watch(
  () => props.focusHost ?? props.target,
  (next, previous) => {
    bind(KEY_LISTENERS, next, previous);
  },
  { immediate: true },
);

/**
 * Listens for a scroll or a resize only while the hint is armed or open (a gallery mounts one per tile: an idle hint hears
 * nothing). A scroll or a resize moves the target under the bubble: it goes, the pointer or focus raises it again where the
 * target now is.
 */
function watchWindow(on: boolean): void {
  const method = on ? 'addEventListener' : 'removeEventListener';
  window[method]('scroll', hide, true);
  window[method]('resize', hide);
}

onBeforeUnmount(() => {
  watchWindow(false);
  trackLift(false);
  bind(POINTER_LISTENERS, null, props.target);
  bind(KEY_LISTENERS, null, props.focusHost ?? props.target);
  hide();
});
</script>

<template>
  <teleport to="body">
    <span
      v-if="visible"
      ref="bubble"
      class="c-tooltip"
      :class="{ 'c-tooltip_placed': placed, 'c-tooltip_card': card === true }"
      role="tooltip"
      :style="{ '--tooltip-x': x + 'px', '--tooltip-y': y + 'px' }"
    >
      <span v-if="$slots.default" class="c-tooltip__body"><slot /></span>
      <span
        v-else
        class="c-tooltip__text"
        :class="{ 'c-tooltip__text_clamped': lines !== undefined }"
        :style="{ '--tooltip-lines': lines ?? 0 }"
        >{{ text }}</span
      >
      <c-kbd v-if="kbd && !byTouch" class="c-tooltip__kbd" :keys="kbd" />
    </span>
  </teleport>
</template>

<style lang="sass" scoped>
// a floating layer: it owns its position, which the script passes in as --tooltip-x / --tooltip-y
.c-tooltip
  position: fixed
  z-index: z(tooltip)
  app-region: no-drag
  -webkit-app-region: no-drag
  left: var(--tooltip-x)
  top: var(--tooltip-y)
  display: flex
  align-items: center
  gap: space(2)
  // its natural width up to the cap: a fixed box next to the window's edge would otherwise shrink to the room left of its `left` and be measured squeezed
  width: max-content
  max-width: size(tooltip-max-w)
  padding: space(1) space(2)
  +squircle(sm)
  +surface(raised)
  box-shadow: shadow()
  white-space: pre-line
  pointer-events: none
  opacity: 0
  +text(label, 1)

.c-tooltip_placed
  opacity: 1
  +transition(opacity)

// a card: the slot lays itself out to the bubble's edges, so its hairlines run the full width
.c-tooltip_card
  display: block
  max-width: size(tooltip-card-w)
  padding: 0

.c-tooltip__text
  min-width: 0
  overflow-wrap: anywhere

.c-tooltip__text_clamped
  +line-clamp(3)
  -webkit-line-clamp: var(--tooltip-lines)

.c-tooltip__kbd
  flex: none

// a slot's content in a row (a switch's modes and the hairlines between them); their tones are the caller's
.c-tooltip__body
  display: flex
  align-items: center
  gap: space(2)
  white-space: nowrap

.c-tooltip_card .c-tooltip__body
  display: block
  white-space: normal
</style>
