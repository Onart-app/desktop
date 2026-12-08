<script setup lang="ts">
import { computed, ref } from 'vue';

import { w } from '../../../../shared/i18n/index.ts';
import { fractionPercent, shortcutKeys } from '../../../../shared/lib/index.ts';
import { CButton, CDivider, CProgress, CTooltip } from '../../../../shared/ui/index.ts';

/**
 * `<c-queue-head :paused :waiting :frozen :phone :eta :parts :segments :progress @pause @clear />` — the top block of the queue popover, on a
 * filled background of its own: the title «Черга» (the queue's state and its numbers are the body's, said once; no meta: memory is the memory
 * pill's); while more than one request stands in the spell, the line of its facts («Усього 7 з 24», its errors; no word for what is counted) with the
 * estimate «≈ 12m» opposite it on the same row, and under it the whole queue's progress drawn in segments (`segments`: how full each is, 0..1; the
 * segments of one frame or of one request are the caller's choice). With one request the estimate stands opposite the title and no line is drawn: that request's own row says its frames. Under the
 * line, two labelled buttons in equal halves on one row: the pause («Пауза», «Продовжити» while paused — the word names the press; keycaps [Shift]+[Q] in the
 * tooltip) and «Очистити чергу» (while anything waits; [Shift]+[Del] in the tooltip; without it the pause takes the whole row). While the event
 * stream is lost nothing can be cleared or paused, so the buttons are gone. The block keeps the scrollbar gutter's width as a margin on a mouse, so
 * its right edge lines up with the rows of the lists below.
 */
const pauseButton = ref<InstanceType<typeof CButton> | null>(null);
const clearButton = ref<InstanceType<typeof CButton> | null>(null);

const props = defineProps<{
  paused: boolean;
  /** Something has not started: «Очистити чергу» is offered. */
  waiting: boolean;
  /** The event stream is lost: nothing can be cleared or paused. */
  frozen: boolean;
  phone: boolean;
  /** How much longer the series takes («≈ 12m»), once the pace is known; null before. */
  eta: string | null;
  /** The facts of the spell («Усього 7 з 24», «2 помилки»), empty while one request stands in it. */
  parts: readonly string[];
  /** How full each segment of the whole queue's line is, 0..1, left to right; empty: no line. */
  segments: readonly number[];
  /** The whole line's fraction, 0..1: its accessible value. */
  progress: number;
}>();

defineEmits<{
  /** The pause button was pressed. */
  pause: [];
  /** «Очистити чергу» was pressed. */
  clear: [];
}>();

/** The whole line's whole percent, the same one the tile and the history circle say for one fraction. */
const percent = computed(() => fractionPercent(props.progress));
</script>

<template>
  <header class="c-queue-head" data-testid="queue-head">
    <div class="c-queue-head__row">
      <h2 class="c-queue-head__title" data-testid="queue-title">
        {{ w().web.widgets.cTopBar.queue.title }}
      </h2>
      <span
        v-if="eta !== null && parts.length === 0"
        class="c-queue-head__eta"
        data-testid="queue-eta"
        >{{ eta }}</span
      >
    </div>
    <div v-if="parts.length > 0" class="c-queue-head__row" data-testid="queue-state">
      <span class="c-queue-head__facts">
        <template v-for="(part, i) in parts" :key="i">
          <c-divider v-if="i > 0" class="c-queue-head__sep" variant="vertical" />
          <span>{{ part }}</span>
        </template>
      </span>
      <span v-if="eta !== null" class="c-queue-head__eta" data-testid="queue-eta">{{ eta }}</span>
    </div>
    <span
      v-if="segments.length > 0"
      class="c-queue-head__line"
      role="progressbar"
      :aria-label="w().web.widgets.cTopBar.queue.progress"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="percent"
      data-testid="queue-segments"
    >
      <c-progress
        v-for="(fill, i) in segments"
        :key="i"
        class="c-queue-head__segment"
        :value="fill"
        :label="w().web.widgets.cTopBar.queue.progress"
        aria-hidden="true"
      />
    </span>
    <div
      v-if="!frozen"
      class="c-queue-head__buttons"
      :class="{ 'c-queue-head__buttons_single': !waiting }"
    >
      <c-button
        ref="pauseButton"
        class="c-queue-head__button"
        compact
        quiet
        data-testid="queue-pause"
        @click="$emit('pause')"
      >
        {{
          paused
            ? w().web.widgets.cTopBar.queue.resumeButton
            : w().web.widgets.cTopBar.queue.pauseButton
        }}
        <c-tooltip
          :target="pauseButton?.$el ?? null"
          :text="
            paused ? w().web.widgets.cTopBar.queue.resume : w().web.widgets.cTopBar.queue.pause
          "
          :kbd="phone ? undefined : shortcutKeys('queue.pause')"
        />
      </c-button>
      <c-button
        v-if="waiting"
        ref="clearButton"
        class="c-queue-head__button"
        compact
        quiet
        data-testid="queue-clear"
        @click="$emit('clear')"
      >
        {{ w().web.widgets.cTopBar.queue.clear }}
        <c-tooltip
          :target="clearButton?.$el ?? null"
          :text="w().web.widgets.cTopBar.queue.clear"
          :kbd="phone ? undefined : shortcutKeys('queue.clear')"
        />
      </c-button>
    </div>
  </header>
</template>

<style lang="sass" scoped>
// a block of its own on a filled background; it ends where the rows below end (the list's scrollbar strip is outside both). The phone's block stands a
// step in from the sheet's edges, its content on the same edges as the rows' (`--queue-inset`)
.c-queue-head
  display: flex
  flex: none
  flex-direction: column
  gap: space(2)
  +surface(nested)
  +squircle(lg)
  +queue-popover(block)

.c-queue-head__row
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  min-height: lh(1)

.c-queue-head__title
  flex: 1 1 auto
  min-width: 0
  +text(value)

// the facts of the spell: one line of parts set apart by vertical hairlines
.c-queue-head__facts
  display: flex
  flex-wrap: wrap
  align-items: center
  min-width: 0
  font-variant-numeric: tabular-nums
  +text(label, 2)

.c-queue-head__sep
  margin: 0 space(2)

// how much longer to wait, a quiet figure opposite the count; it never wraps
.c-queue-head__eta
  flex: none
  font-variant-numeric: tabular-nums
  white-space: nowrap
  +text(label, 3)

// the whole queue's line: a segment each, a well's gap between them
.c-queue-head__line
  display: flex
  gap: space(.5)

.c-queue-head__segment
  flex: 1 1 0
  min-width: 0

// two buttons in equal halves on one row; one alone takes the whole row. They stand a step under the line above (12 px against their own 8),
// so the line and the buttons read as two groups
.c-queue-head__buttons
  display: grid
  grid-template-columns: repeat(2, minmax(0, 1fr))
  gap: space(2)
  +queue-popover(buttons)

// the parent's class in front outranks the button's own: a labelled button of the block's own fill, a touch target on the phone
.c-queue-head .c-queue-head__button
  min-width: 0
  +truncate
  +control-fill
  +phone
    height: size(touch-target)

.c-queue-head__buttons_single
  grid-template-columns: minmax(0, 1fr)
</style>
