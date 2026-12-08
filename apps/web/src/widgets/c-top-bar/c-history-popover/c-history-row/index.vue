<script setup lang="ts">
import { computed, ref } from 'vue';

import { CIcon, CIconButton, CTooltip } from '../../../../shared/ui/index.ts';
import CQueueThumb from '../../c-queue-popover/c-queue-thumb/index.vue';

import type { HistoryRowView } from '../../history-labels.ts';

/**
 * `<c-history-row :view @pick @flip />` — one row of the action history's list, a journal line: two boxes of one
 * height side by side, each on its own background (the `split-row` mixin). The left box holds the act and its time and takes the
 * hover tint and the tooltip (the label, a dead row's reason, what the act was about, the day with the clock); a
 * press on it only puts the focus on the row (`pick` is emitted, the owner says the tooltip on a touch screen). The right box is the
 * 32 px icon square (44 on the phone's sheet), always there: the view's button (↶ rolls back to and including this row, ↷ brings back to
 * this row) or a dead row's quiet «unavailable» mark whose press (`flip`) says the reason. A grey row's words are dimmed, a dead
 * row's dimmer still with no hover fill. The row takes focus by script (`tabindex="-1"`) so the popover can walk the list. The lists of
 * finished jobs and of notifications draw their rows here too: a view with a `count` from two on shows «×3» before the time, a view
 * with a `thumb` hangs that frame's thumbnail in the left padding, one with a `lead` hangs its mark (an icon) there; the icon takes the
 * thumbnail's place while the picture does not load, so the slot is never empty.
 */
const props = defineProps<{
  view: HistoryRowView;
}>();

/** The frame whose thumbnail failed to load: its row shows the mark instead. */
const failedFrame = ref<string | null>(null);
const thumb = computed(() =>
  props.view.thumb != null && props.view.thumb !== failedFrame.value ? props.view.thumb : null,
);

const emit = defineEmits<{
  /** The left box was pressed. */
  pick: [];
  /** The right box (its button or its mark) was pressed. */
  flip: [];
}>();

const row = ref<HTMLElement | null>(null);
const main = ref<HTMLElement | null>(null);

/** A press on the left box puts the focus on the row, so the arrows and Enter go on from there. */
function pick(): void {
  row.value?.focus();
  emit('pick');
}
</script>

<template>
  <li
    ref="row"
    class="c-history-row"
    :class="{
      'c-history-row_undone': view.undone,
      'c-history-row_dead': view.dead,
      'c-history-row_boundary': view.boundary,
      'c-history-row_wrap': view.wrap === true,
    }"
    :data-row-free="
      view.wrap === true ? 'a message that runs on over lines beside its square button' : undefined
    "
    tabindex="-1"
    data-history-row
    :data-key="view.key"
    :data-state="view.dead ? 'dead' : view.undone ? 'undone' : 'done'"
    :data-boundary="view.boundary ? '' : undefined"
  >
    <div ref="main" class="c-history-row__main" data-history-main @click="pick">
      <span v-if="thumb !== null || view.lead" class="c-history-row__slot" data-history-slot>
        <c-queue-thumb
          v-if="thumb !== null"
          :frame="thumb"
          @error="failedFrame = view.thumb ?? null"
        />
        <c-icon
          v-else-if="view.lead"
          class="c-history-row__lead"
          :class="{ 'c-history-row__lead_danger': view.lead.danger === true }"
          :name="view.lead.icon"
        />
      </span>
      <span class="c-history-row__text">{{ view.text }}</span>
      <span v-if="view.count !== undefined && view.count > 1" class="c-history-row__count">
        {{ '×' }}{{ view.count }}
      </span>
      <span v-if="view.time" class="c-history-row__time">{{ view.time }}</span>
      <c-tooltip
        :target="main"
        :text="view.tip.length > 0 ? view.text : ''"
        :rows="view.tip.length > 0 ? view.tip : undefined"
      />
    </div>
    <c-icon-button
      v-if="view.button"
      class="c-history-row__flip"
      :icon="view.button.icon"
      :label="view.button.label"
      :kbd="view.button.kbd"
      tabindex="-1"
      data-history-flip
      @mousedown.prevent
      @click="emit('flip')"
    />
    <c-icon-button
      v-else
      class="c-history-row__flip"
      icon="info"
      :label="view.reason"
      bare
      tabindex="-1"
      data-history-flip
      @mousedown.prevent
      @click="emit('flip')"
    />
  </li>
</template>

<style lang="sass" scoped>
// two boxes of the row's height: the act and its time (primary tone, tertiary once grey), the icon square
.c-history-row
  display: flex
  +row(menu-row)
  height: row-h(menu-row)
  +split-row
  // a sheet's row is a finger high, and its flip button reads the row's height; its right box ends on the sheet's gutter
  +phone
    --row-h: #{size(menu-row-sheet)}
    padding-right: space(4)
  // focus shows by the tint on the left box, as a menu row's does, with no ring (Enter presses the right box)
  &:focus-visible
    outline: none

.c-history-row__main
  +split-row(main)
  // the act's words stand under the head's title
  +sheet-text-start
  position: relative
  cursor: pointer

// the row's one slot: the thumbnail or the act's icon, centred in a box of the thumbnail's size that hangs one gap off the text column, so
// every picture and icon of the list shares one column and the row's middle
.c-history-row__slot
  +sheet-mark($hung-text-start - size(thumb) - space(1))
  display: grid
  place-items: center
  width: size(thumb)
  height: size(thumb)

// a mark with no picture, in the slot
.c-history-row__lead
  width: size(icon-sm)
  height: size(icon-sm)
  +tone(3, icon)

.c-history-row__lead_danger
  +alert-icon

.c-history-row:focus-visible .c-history-row__main
  background: var(--row-hover)

.c-history-row__text
  min-width: 0
  flex: 1
  +text(label, 1)
  +truncate

.c-history-row__count,
.c-history-row__time
  flex: none
  font-variant-numeric: tabular-nums
  +text(label, 3)

// a grey row's words are dimmed; a dead row's are dimmer still, its time with them
.c-history-row_undone .c-history-row__text
  +tone(3)

// a message that says itself whole: the row grows with its lines (never below the row's own height) and the words break instead of being cut
.c-history-row_wrap
  height: auto
  min-height: row-h(menu-row)

.c-history-row_wrap .c-history-row__main
  height: auto
  min-height: var(--row-h)

.c-history-row_wrap .c-history-row__text
  white-space: normal
  overflow: visible
  overflow-wrap: anywhere

.c-history-row_dead .c-history-row__text,
.c-history-row_dead .c-history-row__time
  +tone(3)
  opacity: .7

// a dead row can do nothing: hover and a press do not fill its left box
.c-history-row_dead .c-history-row__main:active
  background: none

+can-hover()
  .c-history-row_dead .c-history-row__main:hover
    background: none

// the right box is always there, at rest and on a touch screen alike
.c-history-row__flip
  flex: none
</style>
