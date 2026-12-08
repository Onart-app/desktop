<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import CIconButton from '../c-icon-button/index.vue';

/**
 * `<c-toast text="Кадр у кошику" undo-label="Скасувати" @undo="…" />` — one toast:
 * a short sentence and, when the action can be undone, «Скасувати». Destructive
 * actions run at once and offer undo here instead of asking first. A `count` above one is the same toast shown that many times in a
 * row («×3» after the text). A `closable` toast ends in a × (the one no clock closes). An `actionLabel` puts a button of its own
 * beside the undo («Показати»). Normally shown through `showToast()` and the `c-toast-host`; the showcase draws it directly.
 */
withDefaults(
  defineProps<{
    text: string;
    /** Shows the undo button with this label. */
    undoLabel?: string | undefined;
    /** Shows a second button, before the undo, with this label. */
    actionLabel?: string | undefined;
    /** How many times the same toast came in a row; shown after the text from two on. */
    count?: number;
    /** Draws the × that closes the toast (a toast that stays until what it is about is settled). */
    closable?: boolean;
  }>(),
  { undoLabel: undefined, actionLabel: undefined, count: 1, closable: false },
);

const emit = defineEmits<{ undo: []; action: []; close: [] }>();
</script>

<template>
  <div
    class="c-toast"
    :class="{ 'c-toast_plain': !undoLabel && !actionLabel && !closable }"
    role="status"
  >
    <span class="c-toast__text">{{ text }}</span>
    <span v-if="count > 1" class="c-toast__count" data-testid="toast-count">{{ `×${count}` }}</span>
    <button
      v-if="actionLabel"
      class="c-toast__action"
      type="button"
      data-testid="toast-action"
      @click="emit('action')"
    >
      {{ actionLabel }}
    </button>
    <button v-if="undoLabel" class="c-toast__undo" type="button" @click="emit('undo')">
      {{ undoLabel }}
    </button>
    <c-icon-button
      v-if="closable"
      class="c-toast__close"
      icon="close"
      :label="w().web.shared.ui.close"
      data-testid="toast-close"
      @click="emit('close')"
    />
  </div>
</template>

<style lang="sass" scoped>
.c-toast
  display: flex
  align-items: center
  gap: space(3)
  max-width: size(toast-max-w)
  min-height: size(touch-target)
  padding: space(2) space(2) space(2) space(4)
  +menu-surface
  pointer-events: auto
  +animate(c-toast-in, toast, null, toast)
  // reduced motion: the end state with a plain fade
  +reduced-motion
    animation: c-toast-fade dur(base) ease()
  +text(body)

.c-toast_plain
  padding: space(2) space(4)

// a toast with its button: on the phone the vertical padding moves to the text, so the 48 px button fills the toast's height and a text of
// two lines still keeps off the edge
.c-toast:not(.c-toast_plain)
  +phone
    padding-block: 0

.c-toast:not(.c-toast_plain) .c-toast__text
  +phone(padding-block, space(2))

// a toast that names several things puts each on its own line
.c-toast__text
  min-width: 0
  white-space: pre-line

// how many times the same toast came: a figure beside the words, in the quieter tone
.c-toast__count
  flex: none
  margin-left: -(space(1))
  font-variant-numeric: tabular-nums
  +tone(3)

// the one action of a toast: the value role, a hover layer
.c-toast__undo,
.c-toast__action
  flex: none
  padding: space(.5) space(2)
  +squircle(sm)
  +text(value)
  +transition(background-color)
  +hover-layer
  // the phone: a 48 px target; the toast's vertical padding gives way to it, so the toast keeps its height
  +phone
    min-height: size(touch-target)

// on the phone the × is as high as the toast's other buttons (a 48 px box, its glyph in the middle)
.c-toast .c-toast__close
  flex: none
  +phone
    width: size(touch-target)
    height: size(touch-target)
</style>
