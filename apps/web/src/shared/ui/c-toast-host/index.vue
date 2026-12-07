<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import CToast from '../c-toast/index.vue';
import { openLayerPanels } from '../floating-layer.ts';
import { toastShift } from './toast-clear.ts';
import {
  dismissToast,
  holdToast,
  releaseToast,
  runToastAction,
  toastAnchor,
  toastBeside,
  toastButton,
  toastSurface,
  toastSurfaceEdge,
  toasts,
  undoToast,
  UNTIL_SETTLED_MS,
} from './toasts.ts';

/**
 * `<c-toast-host />` — mounted once in the app shell: renders the toasts of `showToast()`
 * stacked at the bottom centre, above everything but tooltips. It takes no room and no clicks
 * outside the toasts themselves; a toast's clock stops while the pointer or the focus is on it. They stand on the window's centre, or on `toastAnchor` (`setToastAnchor`: the gallery's
 * bar axis) unless a screen sets `--toast-x` on the root (the preview, which covers the gallery). While a window covers the page
 * (`setToastSurface`: the settings window) they stand inside it, centred on it and above its bottom edge, whatever the others say;
 * over a phone's bottom sheet they stand centred on it with their bottom on its top edge, so a toast never covers the sheet.
 * A toast that stays until what it is about is settled has a × of its own.
 */

// the custom property is set only while a surface asks for an axis (undefined leaves it unset)
const anchorX = computed(() => (toastAnchor.value === null ? undefined : `${toastAnchor.value}px`));

// the window the toasts stand inside: its centre and the distance from its bottom edge to the viewport's, read when it appears, a toast
// comes and the viewport resizes
const frame = ref<{ x: number; bottom: number; flush: boolean } | null>(null);

function measure(): void {
  const el = toastSurface.value;
  if (el === null) {
    frame.value = null;
    return;
  }
  const box = el.getBoundingClientRect();
  const above = toastSurfaceEdge.value === 'above';
  frame.value = {
    x: box.left + box.width / 2,
    bottom: window.innerHeight - (above ? box.top : box.bottom),
    flush: above,
  };
}

watch([toastSurface, toastSurfaceEdge, () => toasts.length], measure, { flush: 'post' });
onMounted(() => {
  window.addEventListener('resize', measure);
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', measure);
  stopClearing();
});

/** The gap kept between a toast and what it stands clear of (`$toast-gap`). */
const CLEAR_GAP = 8;
/** What a screen marks as standing at the window's foot where a toast must not stand over it (a panel's foot). */
const CLEAR_MARK = '[data-toast-clear]';

const host = ref<HTMLElement | null>(null);
const shift = ref({ dx: 0, dy: 0 });
let clearing = 0;

/**
 * Stands the stack clear of what is open, one rule for every screen: an open popover, menu or sheet and every element marked
 * `data-toast-clear` (the phone's parameter foot) are read each frame while a toast shows (a sheet slides in, a list grows),
 * and the stack moves by `toastShift` (above a foot, beside a tall popover). The stack's box at rest is its box less the shift it wears.
 */
function clearOfOpen(): void {
  const el = host.value;
  if (el === null) {
    return;
  }
  const now = el.getBoundingClientRect();
  const rest = {
    left: now.left - shift.value.dx,
    top: now.top - shift.value.dy,
    right: now.right - shift.value.dx,
    bottom: now.bottom - shift.value.dy,
  };
  const covers = [...openLayerPanels(), ...document.querySelectorAll<HTMLElement>(CLEAR_MARK)]
    .filter((cover) => !el.contains(cover))
    .map((cover) => cover.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0);
  const next = toastShift(
    rest,
    covers,
    { width: window.innerWidth, height: window.innerHeight },
    CLEAR_GAP,
  );
  if (next.dx !== shift.value.dx || next.dy !== shift.value.dy) {
    shift.value = next;
  }
}

function clearFrame(): void {
  measure();
  clearOfOpen();
  clearing = requestAnimationFrame(clearFrame);
}

function stopClearing(): void {
  cancelAnimationFrame(clearing);
  clearing = 0;
  shift.value = { dx: 0, dy: 0 };
}

// the loop runs only while a toast is on screen
watch(
  () => toasts.length > 0,
  (any) => {
    if (any && clearing === 0) {
      clearing = requestAnimationFrame(clearFrame);
    } else if (!any) {
      stopClearing();
    }
  },
  { immediate: true },
);

// a leaving toast is taken out of the flow where it stands, so the others settle into their places while it fades. The host is anchored
// at its bottom and centred on its middle, and it collapses when the toast goes absolute, so the toast is pinned against what stays: its
// gap to the host's bottom edge and its width (`.c-toast-host__leaving` centres it on the host's middle)
function pinLeaving(el: Element): void {
  const host = el.parentElement;
  if (el instanceof HTMLElement && host !== null) {
    el.style.setProperty(
      '--leave-bottom',
      `${host.clientHeight - (el.offsetTop + el.offsetHeight)}px`,
    );
    el.style.setProperty('--leave-w', `${el.offsetWidth}px`);
  }
}

// the window's centre and its bottom edge as custom properties (undefined leaves them unset)
const surfaceX = computed(() => (frame.value === null ? undefined : `${frame.value.x}px`));
const surfaceBottom = computed(() =>
  frame.value === null ? undefined : `${frame.value.bottom}px`,
);
</script>

<template>
  <div
    ref="host"
    class="c-toast-host"
    :class="{
      'c-toast-host_surface': frame !== null,
      'c-toast-host_flush': frame?.flush === true,
    }"
    aria-live="polite"
    data-toast-host
    :style="{
      '--toast-anchor': anchorX,
      '--toast-x': surfaceX,
      '--toast-surface': surfaceBottom,
      '--toast-dx': shift.dx + 'px',
      '--toast-dy': shift.dy + 'px',
    }"
  >
    <!-- the newest stands at the bottom, entering from the left; the older ones glide up. A toast leaves the flow where it stands
         (`pinLeaving`) and fades, so the others glide at once -->
    <transition-group
      move-class="c-toast-host__moving"
      leave-active-class="c-toast-host__leaving"
      leave-to-class="c-toast-host__gone"
      @before-leave="pinLeaving"
    >
      <c-toast
        v-for="toast in toasts"
        :key="toast.id"
        :text="toast.text"
        :undo-label="toastButton(toast)"
        :action-label="toastBeside(toast)"
        :count="toast.count"
        :closable="toast.ttl === UNTIL_SETTLED_MS"
        @undo="toast.undo ? undoToast(toast.id) : runToastAction(toast.id)"
        @action="runToastAction(toast.id)"
        @close="dismissToast(toast.id)"
        @pointerenter="holdToast(toast.id)"
        @pointerleave="releaseToast(toast.id)"
        @focusin="holdToast(toast.id)"
        @focusout="releaseToast(toast.id)"
      />
    </transition-group>
  </div>
</template>

<style lang="sass" scoped>
.c-toast-host
  position: fixed
  bottom: var(--toast-offset, #{foot-inset()})
  left: var(--toast-x, var(--toast-anchor, 50%))
  z-index: z(toast)
  display: flex
  flex-direction: column
  align-items: center
  gap: space(2)
  width: max-content
  max-width: 100%
  transform: translate(-50%, calc(var(--toast-lift, 0px) * -1))
  // clear of what is open (`clearOfOpen`): a separate property, so the shift never meets the lift's own transform
  translate: var(--toast-dx, 0px) var(--toast-dy, 0px)
  pointer-events: none
  // a phone screen with its own bottom bar (the preview) sets --toast-offset to clear it; a bar floating over the gallery adds --toast-lift
  +phone(bottom, var(--toast-offset, #{size(toast-offset-phone)}))

// an older toast moves up when a newer one takes the bottom place (its own curve; under reduced motion it jumps)
.c-toast-host__moving
  transition: transform dur(toast) ease(toast)
  +reduced-motion
    transition: none

// a toast that goes: out of the flow at its place, fading; it takes no clicks. A plain fade is the end state under reduced motion too
.c-toast-host__leaving
  position: absolute
  bottom: var(--leave-bottom)
  left: 50%
  translate: -50% 0
  width: var(--leave-w)
  transition: opacity dur(base) ease(in)
  pointer-events: none

.c-toast-host__gone
  opacity: 0

// inside a window that covers the page: above its bottom edge, whatever the page below lifts or offsets
.c-toast-host_surface
  transform: translate(-50%, 0)
  --toast-inside: calc(var(--toast-surface) + #{space(4)})
  bottom: var(--toast-inside)
  +phone(bottom, var(--toast-inside))

// over a sheet: the toast's bottom on the sheet's top edge, without a window's margin
.c-toast-host_flush
  --toast-inside: var(--toast-surface)
</style>
