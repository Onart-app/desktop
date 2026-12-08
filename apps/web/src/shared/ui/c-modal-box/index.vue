<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

import {
  backdropPress,
  dragIsLive,
  FLOATING_LAYERS,
  isEscape,
  isTab,
  restoreFocus,
  trapTab,
  useModalLayer,
} from '../../lib/index.ts';

/** How wide (and, for the settings, how high) the box stands; each name is a token of `variables.sass`. */
type ModalBoxSize =
  /** A sheet of rows, 720 px: the keys window. */
  | 'sheet'
  /** An open book, 976 px: a left page of 432 px and a right page of 544 px (480 px of content and the window's own padding); the right page alone on the phone: the first-run window. */
  | 'book'
  /** The big window, 1200 × 1000 px less the gutters: the settings. */
  | 'wide'
  /** The whole area under the top bar, square-cornered: the settings on the phone. */
  | 'full';

/**
 * `<c-modal-box label size @close>` — the shell of every modal window (ui.md), the one owner of the mechanic: the box on the shared layer
 * below the top bar (`+modal-layer`, so the bar stays live and the page under it turns inert through `useModalLayer`), over a half-dark
 * backdrop; a press that begins and ends on the backdrop closes it. The default slot is the window's own content. Mount it only while
 * the window is open.
 *
 * Keys, one rule for every window: inside the box Tab is trapped (`trapTab`), Esc asks to close (unless a field took it first) and
 * every key stops there, so the page behind never hears it. A key pressed while focus is outside the box (a press began on the
 * backdrop, a control was removed under the pointer, a toast's button) is stopped in the capture phase as well and focus comes back
 * to the box; Esc closes. What passes: the keys of `passKeys` (the window's allow-list), a menu, popover or dialog that floats outside
 * the box (it keeps its own keys), and the Esc that ends a drag. `takeKey` lets a window answer keys of its own before the shell does.
 * A size is only a width and a height; the window's own content brings its padding and its gaps.
 *
 * Focus goes to the box when it opens and comes back on every close, to `returnTo` or to what had it at mount (see `restoreFocus`),
 * unless another dialog has taken focus by then (a window that opens the settings).
 */
const props = withDefaults(
  defineProps<{
    /** The window's accessible name. */
    label: string;
    /** The box's size, a token. */
    size?: ModalBoxSize;
    /** The window's allow-list: a key for which this returns true is left alone, inside the box and outside it (the settings' undo and redo). */
    passKeys?: ((event: KeyboardEvent) => boolean) | undefined;
    /**
     * The window's own answer to a key, asked first (after `passKeys`): true when it took the key, which the shell then only stops.
     * `inside` is whether focus is in the box.
     */
    takeKey?: ((event: KeyboardEvent, inside: boolean) => boolean) | undefined;
    /** Where focus goes back on close; by default the element that had it when the window mounted. */
    returnTo?: Element | null | undefined;
    /** The backdrop's test id; the box's own attributes (`data-testid` and the like) come through the attributes. */
    backdropTestid?: string | undefined;
  }>(),
  {
    size: 'sheet',
    passKeys: undefined,
    takeKey: undefined,
    returnTo: undefined,
    backdropTestid: undefined,
  },
);

const emit = defineEmits<{
  /** The window asks to close: Esc, or a press on the backdrop. The owner closes it; focus is given back on unmount. */
  close: [];
}>();

defineOptions({ inheritAttrs: false });

// the page under the window goes `inert` below its top bar (the bar and its window buttons stay live)
useModalLayer();

const box = ref<HTMLElement | null>(null);
/** What had focus when the window opened, to give it back. */
const opener = props.returnTo ?? document.activeElement;

/** Esc asks to close, unless a field took it first (it reverts its draft and prevents the default) or the key is held down. */
function closeOnEscape(event: KeyboardEvent): boolean {
  if (!isEscape(event) || event.defaultPrevented) {
    return false;
  }
  event.preventDefault();
  if (!event.repeat) {
    emit('close');
  }
  return true;
}

/** A key pressed inside the box. */
function onKeydown(event: KeyboardEvent): void {
  if (props.passKeys?.(event) === true) {
    return;
  }
  if (props.takeKey?.(event, true) !== true) {
    if (isTab(event)) {
      trapTab(event, box.value);
    } else {
      closeOnEscape(event);
    }
  }
  event.stopPropagation();
}

/**
 * A key pressed while focus is outside the box reaches the page behind through its window listeners (`inert` does not stop
 * those). Capturing on the window, the shell takes it: it is the window's own key and goes no further.
 */
function onOutsideKey(event: KeyboardEvent): void {
  const { target } = event;
  if (target instanceof Node && box.value?.contains(target) === true) {
    return;
  }
  if (target instanceof Element && target.closest(FLOATING_LAYERS) !== null) {
    return;
  }
  // a drag is under way: its Esc ends the drag alone
  if (isEscape(event) && dragIsLive()) {
    return;
  }
  if (props.passKeys?.(event) === true) {
    return;
  }
  event.stopImmediatePropagation();
  if (props.takeKey?.(event, false) === true) {
    return;
  }
  if (isTab(event)) {
    trapTab(event, box.value);
  } else if (!closeOnEscape(event)) {
    box.value?.focus({ preventScroll: true });
  }
}

// a press closes the window only when it begins and ends on the backdrop: a selection dragged out of a field does not
const backdrop = backdropPress(() => {
  emit('close');
});

onMounted(() => {
  window.addEventListener('keydown', onOutsideKey, true);
  box.value?.focus({ preventScroll: true });
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onOutsideKey, true);
  const held = document.activeElement;
  // focus that already rests elsewhere than the box (and not on the page itself) is not ours to move
  const ours = held === null || held === document.body || box.value?.contains(held) === true;
  if (ours) {
    // the page behind is `inert` while the window stands: focus goes back once it is live again
    void Promise.resolve().then(() => {
      if (document.activeElement?.closest(FLOATING_LAYERS) == null) {
        restoreFocus(opener);
      }
    });
  }
});

defineExpose({
  /** The dialog's element, for a window that looks inside it or hangs something on it (the toasts). */
  box,
  /** Puts focus back on the box itself. */
  focus: (): void => {
    box.value?.focus({ preventScroll: true });
  },
});
</script>

<template>
  <teleport to="body">
    <div class="c-modal-box" :class="`c-modal-box_${size}`">
      <!-- a press that begins and ends on the backdrop (not on the box) closes the window -->
      <div
        class="c-modal-box__backdrop"
        :data-testid="backdropTestid"
        @pointerdown="backdrop.down"
        @click="backdrop.click"
      />
      <div
        ref="box"
        v-bind="$attrs"
        class="c-modal-box__box"
        :class="`c-modal-box__box_${size}`"
        role="dialog"
        aria-modal="true"
        :aria-label="label"
        tabindex="-1"
        @keydown="onKeydown"
        @pointerdown="backdrop.forget"
      >
        <slot />
      </div>
    </div>
  </teleport>
</template>

<style lang="sass" scoped>
// the gutter around the box in the area under the top bar
$gutter: space(6)
// each size is a token of `variables.sass`, never wider than the area
$sheet-w: min(size(keys-sheet-w), 100%)
$page-w: min(size(first-run-w), 100%)
$book-w: min(calc(#{size(about-w)} + #{size(first-run-w)}), 100%)
$book-min-h: min(size(first-run-h), 100%)
$wide-w: min(size(settings-w), 100%)
$wide-h: min(size(settings-h), calc(100% - #{$gutter * 2}))

// over the area under the top bar: the backdrop is the overlay, the box the window on the bar level, centred in that area
.c-modal-box
  +modal-layer
  app-region: no-drag
  -webkit-app-region: no-drag
  display: flex
  align-items: center
  justify-content: center
  padding: $gutter

.c-modal-box_full
  padding: 0

.c-modal-box__backdrop
  position: absolute
  inset: 0
  +overlay
  +animate(c-fade-in, slow)

.c-modal-box__box
  position: relative
  display: flex
  flex-direction: column
  max-height: 100%
  overflow-y: auto
  outline: none
  +surface(bar)
  box-shadow: shadow()
  app-region: no-drag
  -webkit-app-region: no-drag
  +squircle(lg)
  +animate(c-fade-in, slow)
  +custom-scroll

// the keys window
.c-modal-box__box_sheet
  width: $sheet-w

// the first-run book; as high as the tallest state of a screen, so the box stands still while it changes; its pages scroll inside
.c-modal-box__box_book
  width: $book-w
  min-height: $book-min-h
  overflow: hidden
  +phone
    width: $page-w

// one size for every section, so switching sections never moves the window; the content fills it and scrolls inside
.c-modal-box__box_wide
  display: block
  width: $wide-w
  height: $wide-h
  overflow: hidden

.c-modal-box__box_full
  display: block
  width: 100%
  height: 100%
  overflow: hidden
  border-radius: 0
</style>
