<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { isSpace, keepFocusOnPress } from '../../lib/index.ts';
import CEmptyState from '../c-empty-state/index.vue';
import { SPLIT_START } from '../c-image-stage/compare.ts';
import CImageStage from '../c-image-stage/index.vue';
import { spaceRelease, STAGE_CLOSE_KBD, stageKeyOf } from '../c-image-stage/stage-keys.ts';
import CViewerPhone from './c-viewer-phone/index.vue';
import { usePictureProbe } from './use-picture-probe.ts';

import type { CompareMode } from '../c-image-stage/compare.ts';
import type { StageKey } from '../c-image-stage/stage-keys.ts';
import type { StageLabels } from '../c-image-stage/index.vue';
import type { ViewerImage } from './viewer-image.ts';

/**
 * `<c-image-viewer :images :title v-model:index :phone @close />` — the light form of the gallery's viewer, without its
 * side panel: a model card's pictures, one at a time, with the stage of
 * `c-image-stage` — the same «Назад» floating at the top-left, the footer with the counter and «Вписати | 100%» · − ·
 * +, the same zoom and ←/→ — and none of the preview's side panel, comment, menu or view switch. It fills its
 * parent (`position: absolute; inset: 0`: the settings page hands it a layer over its box, `pointer-events: none`, so the
 * viewer turns them back on) and is `role="dialog"` with the name «<title>: зображення 3 з 8» (no visible title).
 * `index` is the picture shown (`v-model:index`); steps stop at the ends (no wrap, the chevron is not drawn there).

 * A picture with `before` is a before-and-after pair (`src` is the result): the PC form compares the two in the stage (the curtain «Шторка» by default, «Поруч», «Поміняти місцями»; one that fails to load falls back to the result alone) and the phone form shows the result.
 * The PC form is the stage over `src` = the original. The viewer asks the browser for the size of the stand-in and of the
 * original (`usePictureProbe`): the stand-in's is a provisional size (the aspect is the original's, so the fit does not
 * move when the real one arrives) with the zoom held at fit — the footer's − , + and «100%» disabled — until the
 * original is known. A failed original leaves the stand-in with «Оригінал недоступний» in the footer; a picture with
 * nothing to show (both failed, or no stand-in and the original failed) shows the `image` icon and «Зображення
 * недоступне» (the stage then draws no zoom controls). The phone form (`phone`) is its own composition (the stage has no phone mode): a 48 px strip «Назад» ·
 * title · counter (with room for the window's buttons in the app), the picture full bleed in `c-image-picture` with the
 * pinch, the one-finger pan and the double tap of `useTouchStage`, and 44 px chevrons; no footer, no scale, no level.
 * The phone zoom magnifies whatever `src` is: the caller gives it the 1600 px preview, so it is that preview's.

 * Keys on the root (`stageKeyOf`, so the gallery's keys): Esc and a Space tap emit `close` (the hint of «Назад» is `STAGE_CLOSE_KBD`), ←/→ step, + / − and the
 * browser's Ctrl chords zoom, Shift+1 / Ctrl+0 fit, Shift+0 shows 100%, a held Space pans. Every key it takes is
 * `preventDefault`ed and stopped (the page never zooms; the settings window never sees the Esc); Tab is left to the
 * box around. A press on the picture focuses the root (`tabindex="-1"`), and a press on a button leaves the focus on
 * the root too (`keepFocusOnPress`), so the keys keep working after a click on «Назад» or a chevron. The wheel never
 * leaves the viewer: Ctrl zooms at the cursor, the wheel pans. A right click does nothing. The root takes the focus on
 * open (as the gallery's viewer does), so the first ← / → paints no ring on «Назад»; Tab still reaches it. Test ids: the root `image-viewer`, then `viewer-stage`, `viewer-view`, `viewer-picture`, `viewer-back`,
 * `viewer-count`, `viewer-level`, `viewer-note`, `viewer-empty` …
 */
const props = defineProps<{
  images: readonly ViewerImage[];
  /** The model card's name: the dialog's name, the phone strip's title. */
  title: string;
  /** Phone layout: the strip, the picture full bleed, no footer. */
  phone: boolean;
}>();
const emit = defineEmits<{
  /**
   * «Назад», Esc or a Space tap: leave the viewer. `by` says how: `'pointer'` for a mouse or a touch (the last press on the viewer
   * was a pointer's), `'key'` for Esc, a Space tap or «Назад» activated from the keyboard, so the opener can hand the focus
   * back with or without a ring.
   */
  close: [by: 'key' | 'pointer'];
}>();
const index = defineModel<number>('index', { required: true });

const root = ref<HTMLElement | null>(null);
const stage = ref<InstanceType<typeof CImageStage> | null>(null);
const phoneForm = ref<InstanceType<typeof CViewerPhone> | null>(null);
/** The form that is drawn: it answers the keys and the wheel. */
const form = (): InstanceType<typeof CImageStage> | InstanceType<typeof CViewerPhone> | null =>
  props.phone ? phoneForm.value : stage.value;

const current = computed(() => props.images[index.value]);
const hasPrevious = computed(() => index.value > 0);
const hasNext = computed(() => index.value < props.images.length - 1);
const counter = computed(() => `${String(index.value + 1)} / ${String(props.images.length)}`);
const dialogName = computed(() =>
  w().web.shared.ui.imageViewer.dialog({
    title: props.title,
    index: index.value + 1,
    total: props.images.length,
  }),
);
const labels = computed<StageLabels>(() => ({
  previous: w().web.shared.ui.imageViewer.previous,
  next: w().web.shared.ui.imageViewer.next,
  alt: current.value?.label ?? props.title,
}));

// what the browser says of the two pictures: the stand-in's size is the first guess, the original's the real one
const standInUrl = computed(() => current.value?.standIn || undefined);
const original = usePictureProbe(() => current.value?.src);
const standIn = usePictureProbe(() => standInUrl.value);
const size = computed(() => original.size.value ?? standIn.size.value);
const provisional = computed(() => original.size.value === undefined);
// the original failed: the stand-in stays, if there is one that works; with none there is nothing to show
const standingIn = computed(() => standInUrl.value !== undefined && !standIn.failed.value);
const shownStandIn = computed(() => (standingIn.value ? standInUrl.value : undefined));
const note = computed(() =>
  original.failed.value && standingIn.value
    ? w().web.shared.ui.imageViewer.originalUnavailable
    : undefined,
);
// nothing to show: the original failed and there is no stand-in that works
const unavailable = computed(() => original.failed.value && !standingIn.value);
const itemKey = computed(() => current.value?.src ?? '');

// a before-and-after pair (the PC form): the stage compares the input with the result, the curtain first; one that cannot be loaded falls back to the result alone
const earlier = usePictureProbe(() => current.value?.before);
const pair = computed(
  () =>
    !props.phone &&
    current.value?.before !== undefined &&
    !earlier.failed.value &&
    !original.failed.value,
);
const flipped = ref(false);
const mode = ref<CompareMode>('curtain');
const split = ref(SPLIT_START);
watch(itemKey, () => {
  flipped.value = false;
  split.value = SPLIT_START;
});
/** The stage's picture A and, in a pair, its B: the input then the result, or the other way round after «Поміняти місцями». */
const sides = computed(() => {
  const result = {
    src: current.value?.src ?? '',
    standIn: shownStandIn.value,
    size: size.value,
    provisional: provisional.value,
  };
  if (!pair.value) {
    return { a: result, b: undefined, key: itemKey.value };
  }
  const input = {
    src: current.value?.before ?? '',
    standIn: undefined,
    size: earlier.size.value,
    provisional: earlier.size.value === undefined,
  };
  const [a, b] = flipped.value ? [result, input] : [input, result];
  return { a, b, key: `${itemKey.value}|${current.value?.before ?? ''}|${String(flipped.value)}` };
});

/** Shows the neighbour on `direction`, when there is one. */
function step(direction: 'previous' | 'next'): void {
  const next = index.value + (direction === 'next' ? 1 : -1);
  if (next >= 0 && next < props.images.length) {
    index.value = next;
    // a chevron pressed by key goes away at the end of the row and takes the focus with it: the keys stay ours
    void nextTick().then(() => {
      if (root.value !== null && !root.value.contains(document.activeElement)) {
        root.value.focus({ preventScroll: true });
      }
    });
  }
}

/** True from a press on the viewer until the next key: a close in between came from a pointer. */
let pointerLast = false;

/** Closes; a key since the last press means the keyboard closed it (a click on «Назад» comes after a press, Enter after a key). */
function closeBy(source: 'key' | 'pointer'): void {
  emit('close', source === 'pointer' && pointerLast ? 'pointer' : 'key');
}

/** When the Space that armed a pan went down (`performance.now()`), for the release to tell a tap from a hold. */
let holdAt = 0;

/** What a key of the stage does here. */
const RUN: Record<StageKey, () => void> = {
  close: () => {
    closeBy('key');
  },
  previous: () => {
    step('previous');
  },
  next: () => {
    step('next');
  },
  'zoom-in': () => {
    form()?.command('in');
  },
  'zoom-out': () => {
    form()?.command('out');
  },
  fit: () => {
    form()?.command('fit');
  },
  actual: () => {
    form()?.command('actual');
  },
  hold: () => {
    if (form()?.armed !== true) {
      holdAt = performance.now();
    }
    form()?.hold();
  },
};

function onKeydown(event: KeyboardEvent): void {
  pointerLast = false;
  const key = stageKeyOf(event, {
    zoomed: form()?.zoomed === true,
    onButton: event.target instanceof HTMLButtonElement,
  });
  if (key === null) {
    return;
  }
  // taken: the browser's own zoom chord, the page behind and the settings window must not act on it too
  event.preventDefault();
  event.stopPropagation();
  RUN[key]();
}

/** Space went up after it armed a pan: a tap (quick, no drag) closes, a hold or a drag does not. */
function onKeyup(event: KeyboardEvent): void {
  if (!isSpace(event) || form()?.armed !== true) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (spaceRelease(performance.now() - holdAt, form()?.release() ?? false) === 'close') {
    closeBy('key');
  }
}

/** The window lost focus with Space down: its keyup will never come, so the pan is disarmed. */
function onBlur(): void {
  form()?.release();
}

/** The wheel stays in the viewer (the card behind must not scroll): Ctrl zooms at the cursor, the wheel pans. */
function onWheel(event: WheelEvent): void {
  form()?.wheel(event);
}

function onPress(event: MouseEvent): void {
  pointerLast = true;
  keepFocusOnPress(event, root.value);
}

onMounted(() => {
  window.addEventListener('blur', onBlur);
  void nextTick().then(() => {
    root.value?.focus({ preventScroll: true });
  });
});
onBeforeUnmount(() => {
  window.removeEventListener('blur', onBlur);
});
</script>

<template>
  <div
    v-if="current"
    ref="root"
    class="c-image-viewer"
    role="dialog"
    :aria-label="dialogName"
    tabindex="-1"
    data-testid="image-viewer"
    @keydown="onKeydown"
    @keyup="onKeyup"
    @mousedown="onPress"
    @contextmenu.prevent
    @wheel.prevent="onWheel"
  >
    <c-image-stage
      v-if="!phone"
      ref="stage"
      class="c-image-viewer__form"
      :item-key="sides.key"
      :src="sides.a.src"
      :stand-in="sides.a.standIn"
      :size="sides.a.size"
      :provisional="sides.a.provisional"
      :against="
        sides.b === undefined
          ? undefined
          : {
              key: `${sides.key}|b`,
              src: sides.b.src,
              standIn: sides.b.standIn,
              size: sides.b.size,
            }
      "
      :mode="mode"
      :split="split"
      :counter="counter"
      :has-previous="hasPrevious"
      :has-next="hasNext"
      :labels="labels"
      :note="note"
      :empty="unavailable"
      :close-kbd="STAGE_CLOSE_KBD"
      testid="viewer"
      @step="step"
      @close="closeBy('pointer')"
      @split="(value) => (split = value)"
      @mode="(value) => (mode = value)"
      @swap="flipped = !flipped"
    />
    <c-viewer-phone
      v-else
      ref="phoneForm"
      class="c-image-viewer__form"
      :item-key="itemKey"
      :src="current.src"
      :stand-in="shownStandIn"
      :size="size"
      :provisional="provisional"
      :counter="counter"
      :title="title"
      :has-previous="hasPrevious"
      :has-next="hasNext"
      :labels="labels"
      :empty="unavailable"
      @step="step"
      @close="closeBy('pointer')"
    />
    <div
      v-if="unavailable"
      class="c-image-viewer__empty"
      :class="{ 'c-image-viewer__empty_phone': phone }"
      data-testid="viewer-empty"
    >
      <c-empty-state icon="image" :text="w().web.shared.ui.imageViewer.unavailable" />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the viewer fills the layer the page gives it; the layer is `pointer-events: none` so the card behind stays alive when
// no viewer is open, and the viewer takes them back. The root holds focus with no ring (a container, not a control):
// the ring belongs to the controls reached with Tab.
.c-image-viewer
  position: absolute
  inset: 0
  display: grid
  grid-template-columns: minmax(0, 1fr)
  grid-template-rows: minmax(0, 1fr)
  min-height: 0
  +surface(gallery)
  outline: none
  pointer-events: auto
  &:focus-visible
    outline: none

// the stage or the phone form, whichever is drawn, fills the viewer
.c-image-viewer__form
  min-height: 0

// nothing to show: the picture's own icon, large, over a few words, in the middle of the picture's area (the stage's footer below)
.c-image-viewer__empty
  position: absolute
  inset: 0 0 stage-foot() 0
  display: flex
  pointer-events: none

// no footer on the phone; its strip is above
.c-image-viewer__empty_phone
  inset: size(topbar) 0 0 0
</style>
