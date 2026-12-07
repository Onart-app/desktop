<script setup lang="ts">
import type { BarDot } from '../bar-dot.ts';

/**
 * `<c-bar-dot :dot />` — the dot at the top right of a bar icon that says what the icon's list is doing (`BarDot`): lit while work moves,
 * blinking while it stands, red while the only thing left is a failure, grey while the list holds only finished records, white while it
 * holds news he has not read. It is out of
 * the flow, so nothing in the bar moves when it appears; the parent's trigger is its positioning box. Nothing is drawn for `null`.
 */
defineProps<{ dot: BarDot }>();
</script>

<template>
  <span
    v-if="dot !== null"
    class="c-bar-dot"
    :class="`c-bar-dot_${dot}`"
    aria-hidden="true"
    data-testid="bar-dot"
    :data-state="dot"
  />
</template>

<style lang="sass" scoped>
.c-bar-dot
  +top-bar-pill(ping)

.c-bar-dot_finished
  background: icon-ink(3)

.c-bar-dot_moving,
.c-bar-dot_news
  background: icon-ink(1)

// blinking: the lit dot breathes (the icon pulse's rule: half the light at the middle of the beat, none under reduced motion)
.c-bar-dot_standing
  background: icon-ink(1)
  +animate(c-icon-pulse, pulse, infinite, inout)

// the phone has no tooltip to say what a dot means: it keeps a dot for a failure or news to read, and working shows by the icon's tone
.c-bar-dot_moving,
.c-bar-dot_standing,
.c-bar-dot_finished
  +phone(display, none)

// the alarm is the danger tone, brighter than the grey of the history's dot
.c-bar-dot_failed
  background: signal(danger)
</style>
