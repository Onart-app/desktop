<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref, watch } from 'vue';

import { cancelJobWord, jobStateWord, skipJobWord } from '../../../entities/frame/index.ts';
import { formatPercent, shortcutKeys, useLivePicture } from '../../../shared/lib/index.ts';
import { CButton, CDivider, CIconButton, CProgress, CTooltip } from '../../../shared/ui/index.ts';
import { holdLivePicture } from '../live-handover.ts';
import { useTileFacts } from '../tile-facts.ts';
import { workView } from './chip.ts';
import { nextFocus } from './focus.ts';

import type { Focus } from './focus.ts';
import type { PendingEntry } from '../sections.ts';
import type { EngineState } from '@onart/contracts';

/** The gallery's words, read while drawing. */
const t = () => w().web.widgets.cGallery;

/**
 * `<c-gallery-work :entry :paused :touch :over :tile :engine-state :failure />` — what a tile says about the work behind it (plan
 * 3.95, 3.110): while there is no picture the state of the frame in front in words in the middle, with a thin bar above the chip when
 * the engine counts. The frames still to come are the top bar's count and the group's accessible name («ще N у черзі»). While the job
 * runs and the studio holds a live preview (`entry.previewUrl`), the picture fills the box with nothing over its middle: it
 * starts blurred (`__focus`, a backdrop blur that falls with the progress and never grows while one frame is in front, `focus.ts`) and comes
 * into focus; the progress is one glass chip at the bottom left, in the form of the finished tiles' chips: «2 / 4» (a request of several
 * frames) and the percent, or, with a picture and no count, the state word. Under 140 px wide the chip keeps the progress alone, under
 * 88 px it is gone (the hint and the accessible name say it). A load that is under way is never cancelled (on a slow link the pictures would never land): when it ends
 * the picture is shown and the newest URL is fetched next. A picture is replaced only once the next is decoded (no flicker); a
 * fetch that fails keeps the picture on screen, and the plain surface is what the box shows only while it has had none; when the job is done
 * the last picture passes to the finished frame's tile (`live-handover.ts`). The
 * running one breathes until its first picture, and keeps counting even while the queue is `paused` (it finishes its frame); the
 * ones that wait say «пауза». A job that waits for a model not on its way into memory offers «Потрібне в памʼять» under its words
 * (the queue head's act, from the gallery's tile facts; a box under 140 px leaves it to the queue). A × on its top-right cancels the frame in front (`cancel`; it fades in with `over`, the pointer on the
 * host; a touch screen has no hover, so a standalone pending tile leaves it to its «⋯» menu, and a tile over a picture
 * (`tile`) draws it at the bottom-right in a 44 px hit area; a box under 88 px leaves it to the menu and the keys).
 * The host places it (the layer fills the host's box and takes no click but the ×): the pending tile of a request is
 * one host (`c-gallery-pending`), the tile of a card that gets a new version the other (`c-gallery-tile`, `tile`: the layer
 * lies over the card's picture, dimmed while it has no preview of its own).
 */
const props = defineProps<{
  entry: PendingEntry;
  /** The studio's queue is paused: a tile that waits says «пауза» (the one that ran is back among them: a pause stops it). */
  paused: boolean;
  /** The screen has no hover. */
  touch: boolean;
  /** The pointer is on the host: the × is drawn. */
  over: boolean;
  /** The host is a finished picture (a card's tile): the layer dims it and has no surface of its own. */
  tile?: boolean;
  /** The engine's state: loading a model or a failure speaks for the job at the head (the row reads it once). */
  engineState?: EngineState | undefined;
  /**
   * The memory window's word for a part this job waits for whose load failed («не завантажилось»): the tile says it instead of
   * «модель не в памʼяті», one state one word. Absent while none of them failed.
   */
  failure?: string | null | undefined;
}>();

const emit = defineEmits<{
  /** The × was pressed: cancel this one job. */
  cancel: [entry: PendingEntry];
  /** The square button at the chip's right was pressed: finish the frame in front from the steps done so far. */
  skip: [entry: PendingEntry];
}>();

// when the frame in front waits too, its own word already says «у черзі»: the rest is only «ще N»
const behind = computed(() => {
  if (props.entry.more === 0) {
    return '';
  }
  const live = props.entry.state === 'running' || props.entry.state === 'starting';
  return live ? t().pending.moreQueued(props.entry.more) : t().pending.more(props.entry.more);
});

// the same word as the queue row's (entities/frame): one job, one word
const state = computed(() =>
  jobStateWord(
    {
      state: props.entry.state,
      loading: props.entry.loading,
      noFit: props.entry.noFit,
      procedure: props.entry.procedure?.mode,
    },
    { paused: props.paused, engineState: props.engineState, failure: props.failure },
  ),
);
// the request's frames, in words for the group's name, and as the chip writes them
const several = computed(() => props.entry.total > 1);
const place = computed(() => `${String(props.entry.nth)} / ${String(props.entry.total)}`);
const label = computed(() =>
  [
    props.entry.count === null
      ? state.value
      : t().pending.stateStep(state.value, props.entry.count.step, props.entry.count.steps),
    several.value ? t().pending.frame(props.entry.nth, props.entry.total) : '',
    behind.value,
  ]
    .filter((part) => part !== '')
    .join(', '),
);

// a finger has no hover: over a picture the × is always drawn (its own corner), and a standalone tile has the «⋯» menu instead
const cancelShown = computed(() => props.tile === true || !props.touch);

// a job that waits for a model that is not on its way into memory offers the way out on its own tile: the queue's «Потрібне в памʼять»
const facts = useTileFacts();
/** The «Потрібне в памʼять» button, the target of the tooltip that says why it cannot work. */
const loadButton = ref<{ $el: HTMLElement } | null>(null);
const loadOffered = computed(
  () => props.entry.state === 'waiting_model' && !props.entry.loading && facts.canLoadNeeded.value,
);

// the live preview on screen: an object URL of a picture that has already decoded, so swapping is never blank; when this layer goes
// or its job is done and another takes the front, the last picture passes to the finished frame's tile (`live-handover.ts`)
const shown = useLivePicture(() => props.entry.previewUrl, {
  owner: () => props.entry.id,
  give: holdLivePicture,
});

// the picture's blur: what is left of it, never more than a report before for the same frame in front (`focus.ts`)
const focus = ref<Focus>(nextFocus(null, props.entry.id, props.entry.progress));
watch(
  () => [props.entry.id, props.entry.progress] as const,
  ([frame, progress]) => {
    focus.value = nextFocus(focus.value, frame, progress);
  },
);

// which parts are drawn (`chip.ts`); where the box is too narrow for the place the chip is the figure alone (the styles)
const view = computed(() =>
  workView({
    several: several.value,
    progress: props.entry.progress,
    skip: props.entry.skip,
    picture: shown.value !== null,
  }),
);
const figure = computed(() => {
  if (view.value.percent !== null) {
    return formatPercent(view.value.percent);
  }
  return view.value.stateInChip ? state.value : null;
});
</script>

<template>
  <div
    class="c-gallery-work"
    :class="{
      'c-gallery-work_running': !tile && entry.state === 'running' && shown === null,
      'c-gallery-work_tile': tile,
      'c-gallery-work_dim': tile && shown === null,
      'c-gallery-work_touch': touch,
      'c-gallery-work_chip': touch && !tile,
    }"
    role="group"
    :aria-label="label"
    data-testid="work"
  >
    <img
      v-if="shown !== null"
      class="c-gallery-work__image"
      :src="shown"
      alt=""
      draggable="false"
    />
    <span
      v-if="shown !== null"
      class="c-gallery-work__focus"
      data-testid="work-focus"
      :style="{ '--c-focus': String(focus.left) }"
    />
    <div
      v-if="cancelShown"
      data-testid="work-cancel"
      class="c-gallery-work__cancel"
      :class="{
        'c-gallery-work__cancel_shown': over || touch,
        'c-gallery-work__cancel_touch': touch,
      }"
      @pointerdown.stop
      @click.stop="emit('cancel', entry)"
      @dblclick.stop
    >
      <c-icon-button
        icon="close"
        :label="cancelJobWord()"
        :kbd="shortcutKeys('queue.cancel-job')"
        scrim
        tabindex="-1"
      />
    </div>
    <!-- nothing stands over a live picture's middle: its state word is the chip's -->
    <span
      v-if="view.stateInMiddle"
      class="c-gallery-work__state"
      data-testid="work-state"
      :class="{ 'c-gallery-work__state_offered': loadOffered && !failure }"
      >{{ state }}</span
    >
    <c-button
      v-if="loadOffered"
      ref="loadButton"
      class="c-gallery-work__load"
      compact
      quiet
      :idle="facts.loadNeededOff.value !== null"
      :aria-disabled="facts.loadNeededOff.value !== null ? true : undefined"
      data-testid="work-load-needed"
      @pointerdown.stop
      @click.stop="facts.loadNeededOff.value === null && facts.loadNeeded()"
      @dblclick.stop
    >
      {{ w().common.neededToMemory }}
      <c-tooltip :target="loadButton?.$el ?? null" :text="facts.loadNeededOff.value ?? ''" />
    </c-button>
    <c-progress
      v-if="view.bar"
      class="c-gallery-work__bar"
      :value="entry.progress"
      :label="state"
    />
    <div
      v-if="view.chip"
      class="c-gallery-work__chip"
      :class="{
        'c-gallery-work__chip_place': figure === null && !view.skip,
        'c-gallery-work__chip_bare': view.skip && !view.place && figure === null,
      }"
      data-testid="work-chip"
    >
      <span v-if="view.place" class="c-gallery-work__place" data-testid="work-place">{{
        place
      }}</span>
      <c-divider
        v-if="view.place && figure !== null"
        class="c-gallery-work__rule"
        variant="vertical"
      />
      <span v-if="figure !== null" class="c-gallery-work__figure" data-testid="work-figure">{{
        figure
      }}</span>
      <c-icon-button
        v-if="view.skip"
        class="c-gallery-work__skip"
        icon="play"
        :size="touch ? 'default' : 'compact'"
        :label="skipJobWord()"
        tabindex="-1"
        data-testid="work-skip"
        @pointerdown.stop
        @click.stop="emit('skip', entry)"
        @dblclick.stop
      />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the layer fills its host and is quiet to the pointer: the host keeps the hint, the context menu and the clicks, the × alone takes its own
.c-gallery-work
  position: absolute
  inset: 0
  display: flex
  flex-direction: column
  align-items: center
  justify-content: center
  gap: space(.5)
  overflow: hidden
  pointer-events: none
  +squircle(sm)
  +surface-context(raised)
  font-variant-numeric: tabular-nums

// a pending tile stands on its own surface, one level lighter than a finished frame's so a request that waits is seen on the gallery's
// ground, and breathes while the first picture is on its way; a card's tile has its picture, dimmed until the preview comes so the
// words stay legible on it
.c-gallery-work:not(.c-gallery-work_tile)
  background: surface(raised)

.c-gallery-work_running
  --tile-pulse-to: #{surface(nested)}
  +animate(c-tile-pulse, pulse, infinite)

.c-gallery-work_dim
  background: exception(picture-dim)

// the state word over a picture dimmed that little reads on its own shade, in either theme (a dark word on a dark picture did not)
.c-gallery-work_dim .c-gallery-work__state
  border-radius: radius(xs)
  +on-picture

// the × top-right (like a tile's quick actions), fading in on hover; over a picture on a touch screen it stays in the bottom-right corner,
// where a finger finds it and the «⋯» of the frame menu is not covered
.c-gallery-work__cancel
  position: absolute
  top: space(2)
  right: space(2)
  opacity: 0
  pointer-events: none
  +transition(opacity)
  +container-below(tile, tile-tiny)
    display: none

.c-gallery-work__cancel_shown
  opacity: 1
  pointer-events: auto

.c-gallery-work__cancel_touch
  top: auto
  bottom: space(.5)
  right: space(.5)
  display: flex
  align-items: center
  justify-content: center
  width: size(touch-target)
  height: size(touch-target)

// the live preview fills the box and nothing stands over its middle
.c-gallery-work__image
  position: absolute
  inset: 0
  width: 100%
  height: 100%
  object-fit: cover
  pointer-events: none

// the picture comes into focus: a layer with no fill of its own whose backdrop blur is the table's amount times what `focus.ts` leaves
// of it, eased over about the time between two reports. The table's amount is for a tile of the slider's middle (420 px, its long
// side); the blur is the same share of any tile's long side, so a small tile is not wiped out by it nor a big one left clear
.c-gallery-work__focus
  position: absolute
  inset: 0
  backdrop-filter: blur(calc(#{blur-share(focus, 420px)} * var(--c-focus, 1)))
  pointer-events: none
  transition-property: backdrop-filter
  transition-duration: dur(focus)
  transition-timing-function: ease(inout)
  +reduced-motion
    transition-duration: dur(none)

// a line never breaks: it keeps the box's inner padding (8 px each side, 4 px under 88 px) and is cut with an ellipsis
// when the box is too narrow for it; the chip's inner padding is the same
.c-gallery-work__state,
.c-gallery-work__chip
  position: relative
  box-sizing: border-box
  max-width: 100%
  padding-inline: space(2)
  +container-below(tile, tile-tiny)
    padding-inline: space(1)
  overflow: hidden
  text-overflow: ellipsis
  white-space: nowrap

.c-gallery-work__state
  +text(label)

// the button says «потрібне в памʼять» itself, so the state word beside it is not repeated; a box too small for the button keeps the word
.c-gallery-work__state_offered
  display: none
  +container-below(tile, tile-narrow)
    display: block

// the way out of a wait for a model: it takes the pointer (the layer does not), and a box too small for it leaves it to the queue
.c-gallery-work__load
  position: relative
  max-width: 100%
  pointer-events: auto
  +container-below(tile, tile-narrow)
    display: none

// the status chip: the finished tiles' glass chip (their bottom row's height and insets) at the bottom left, as wide as its words
$edge: space(2)
$chip-h: size(control-md)
$chip-h-touch: size(control-lg)
$after-more: $edge + size(control-lg) + space(1)
$chip-room: calc(100% - #{2 * $edge})
$chip-room-after-more: calc(100% - #{$after-more + $edge})
$above-chip: $edge + $chip-h + space(1)
$above-chip-touch: $edge + $chip-h-touch + space(1)

.c-gallery-work__chip
  position: absolute
  bottom: $edge
  left: $edge
  box-sizing: border-box
  display: flex
  align-items: center
  gap: space(2)
  max-width: $chip-room
  height: $chip-h
  +float-bar
  +squircle(sm)
  +text(label, 1)
  font-variant-numeric: tabular-nums
  white-space: nowrap
  // a box under 88 px has no room for it (the hint and the group's name say it)
  +container-below(tile, tile-tiny)
    display: none

.c-gallery-work_touch .c-gallery-work__chip
  height: $chip-h-touch

// a request's own tile on a touch screen has the «⋯» chip first (the host): this one stands right after it in the row
.c-gallery-work_chip .c-gallery-work__chip
  left: $after-more
  max-width: $chip-room-after-more

// the place and the progress are one line each; a box under 140 px keeps the progress alone, and a chip that would be the place alone is gone
.c-gallery-work__place,
.c-gallery-work__figure
  overflow: hidden
  text-overflow: ellipsis

.c-gallery-work__place,
.c-gallery-work__rule
  +container-below(tile, tile-narrow)
    display: none

.c-gallery-work__chip_place
  +container-below(tile, tile-narrow)
    display: none

// the skip button ends the chip's row (a square, the chip's own gap before it); the layer is quiet to the pointer, this alone takes it
.c-gallery-work__skip
  flex: none
  pointer-events: auto

// the button yields, never the chip's own words: in a box too narrow for «2 / 4», the percent and the button, the button is not drawn
// (skip stays in the tile's menu and the queue row), and a chip left with nothing but the button goes with it
.c-gallery-work__skip
  +container-below(tile, tile-skip)
    display: none

.c-gallery-work__chip_bare
  +container-below(tile, tile-skip)
    display: none

// the shared progress bar (its track and runner are the raised surface's), a gutter from the box's edges, above the chip's row
.c-gallery-work__bar
  position: absolute
  right: $edge
  bottom: $above-chip
  left: $edge
  +container-below(tile, tile-tiny)
    bottom: $edge

.c-gallery-work_touch .c-gallery-work__bar
  bottom: $above-chip-touch
</style>
