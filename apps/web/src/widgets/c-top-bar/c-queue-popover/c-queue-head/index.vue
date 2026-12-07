<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { shortcutKeys } from '../../../../shared/lib/index.ts';
import { CIconButton } from '../../../../shared/ui/index.ts';

/**
 * `<c-queue-head :paused :waiting :frozen :phone :eta @pause @clear />` — the head of the queue popover: the
 * title is «Черга» (the queue's state and its numbers are the body's, said once; no meta: memory is the memory pill's), the estimate «≈ 12m», and
 * two icon buttons at the right edge on one line that never wraps: «Очистити чергу» (a trash, while anything waits; the word and
 * [Shift]+[Del] are its tooltip) and the pause button (⏸, or ▶ while paused — the icon names the action; keycaps [Shift]+[Q]).
 * While the event stream is lost nothing can be cleared or paused, so both are gone and the head keeps its height. It keeps the scrollbar
 * gutter's width as a margin on a mouse (the head ends where the rows and the section heads end), so the trailing column lines up with the
 * list of «Далі» below.
 */
defineProps<{
  paused: boolean;
  /** Something has not started: «Очистити чергу» is offered. */
  waiting: boolean;
  /** The event stream is lost: nothing can be cleared or paused. */
  frozen: boolean;
  phone: boolean;
  /** How much longer the series takes («≈ 12m»), once the pace is known; null before. */
  eta: string | null;
}>();

defineEmits<{
  /** ⏸ / ▶ was pressed. */
  pause: [];
  /** «Очистити чергу» was pressed. */
  clear: [];
}>();
</script>

<template>
  <header class="c-queue-head">
    <h2 class="c-queue-head__title" data-testid="queue-title">
      {{ w().web.widgets.cTopBar.queue.title }}
    </h2>
    <span v-if="eta !== null" class="c-queue-head__eta" data-testid="queue-eta">{{ eta }}</span>
    <c-icon-button
      v-if="waiting && !frozen"
      class="c-queue-head__button"
      icon="trash"
      :label="w().web.widgets.cTopBar.queue.clear"
      :kbd="phone ? undefined : shortcutKeys('queue.clear')"
      data-testid="queue-clear"
      @click="$emit('clear')"
    />
    <c-icon-button
      v-if="!frozen"
      class="c-queue-head__button"
      data-testid="queue-pause"
      :icon="paused ? 'play' : 'pause'"
      :label="paused ? w().web.widgets.cTopBar.queue.resume : w().web.widgets.cTopBar.queue.pause"
      :kbd="phone ? undefined : shortcutKeys('queue.pause')"
      @click="$emit('pause')"
    />
  </header>
</template>

<style lang="sass" scoped>
.c-queue-head
  display: flex
  flex: none
  align-items: center
  gap: space(1)
  min-height: size(icon-btn)
  +sheet-text-start
  padding-right: space(1)
  // ends where the rows end (the list's scrollbar strip is outside both): one right edge for head, heads and rows
  +gutter-room-margin
  // the phone's sheet: the bar's 16 px gutter at both edges (the buttons are 44 px boxes ending on it), one hairline under the head
  +phone
    padding-inline: space(4)
  +top-bar-popover(head-rule)

.c-queue-head__title
  // the queue's name takes the rest of the line, so the buttons stand at the right edge
  flex: 1 1 auto
  +text(value)

// how much longer to wait, a quiet figure after the title; it never wraps
.c-queue-head__eta
  flex: none
  margin-right: space(1)
  font-variant-numeric: tabular-nums
  white-space: nowrap
  +text(label, 3)

// the buttons are 44 px targets on the phone
.c-queue-head__button
  flex: none
  +phone
    width: size(touch-target)
    height: size(touch-target)
</style>
