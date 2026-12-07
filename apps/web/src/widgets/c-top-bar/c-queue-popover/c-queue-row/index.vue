<script setup lang="ts">
import { computed, onMounted, onUpdated, ref } from 'vue';

import { skipJobWord } from '../../../../entities/frame/index.ts';
import { w } from '../../../../shared/i18n/index.ts';
import { isCut, shortcutKeys } from '../../../../shared/lib/index.ts';
import {
  CDivider,
  CIcon,
  CIconButton,
  CProgress,
  CStepper,
  CTooltip,
} from '../../../../shared/ui/index.ts';
import CQueueThumb from '../c-queue-thumb/index.vue';
import CQueueWord from './c-queue-word/index.vue';

import type { RowView } from '../queue-labels.ts';

/**
 * `<c-queue-row :view :frozen :first />` — one row of the queue popover: what (the job's prompt; for a call to the local LLM,
 * its label, with ✦ hanging in the left padding), and the right meta (the terminal when the request came from the
 * CLI, its author in the tooltip — the user's own requests carry no mark and no name —, then the project's name
 * when it is not the open one and «×N» for a turn of several live jobs; for an LLM call the seconds) on the first line, so
 * every prompt starts at one x and the count takes its real width. A row with a
 * `state` shows where the job stands on a second line («Зараз»); a «Далі» row has none (its section head says it) and is one
 * 32 px line. The running job's bar (`c-progress`) stands under its state line, as wide as the row's text: filled to its progress, or for an LLM call (which
 * does not say how far it is) a segment that travels. A post-processing row hangs its source frame's thumbnail (`view.thumb`) in the left padding. The trailing × takes no room at rest and slides in on hover and focus, the text giving way (always there on a touch
 * screen and on the phone, where it is a 44 px target) and says `cancel`; it is left out while the event stream is lost
 * (`frozen`), when the row is shown in the tertiary tone, and while an LLM call only cools down (no slot is held for it).
 * A row that ended without its file (`view.remove`) has a second such button beside the first (`remove`: drop the failure, or delete the leftover). A «Далі» row centres its text with the × on one line; hover fills the row, focus draws a ring instead. The row takes focus by script (`tabindex="-1"`) so the popover can walk the list; `first` marks the one
 * that gets focus on open. A generate request's row (`view.count`) carries «− n1/n2 +» (`c-stepper`: n1 the frames made, n2 the request's
 * frames that − and + change, a typed number settling on Enter or blur) in the count's place, left of the ×, at rest and under the pointer, or, on a row
 * with a state line (the request in work), at that line's end, its skip and × then standing on the first line above it; it emits `count` with
 * the new total, stands disabled while the stream is lost, and bumping `resync` shows the true total again after a refused change. A group row (`view.fold`: a model with several files) hangs a chevron where ✦ would, unfolds into its files when pressed and shows its second line's `detail` after the state. A job that waits for a model not in memory says «чекає модель» as a link that opens the memory window. On the phone's sheet the text edge is the sheet's 16 px gutter and
 * the marks (✦, the chevron, the thumbnail) stand in the line before the text instead of hanging in the gutter; the × box ends on the same gutter.
 */
const props = withDefaults(
  defineProps<{
    view: RowView;
    /** The event stream is lost: the row may be stale, so it cannot be cancelled. */
    frozen: boolean;
    /** The popover focuses this row when it opens. */
    first: boolean;
    /** The sheet draws a × on some row, so the phone's row keeps the column for it; false: no row has one and the text takes the whole line. */
    column?: boolean;
    /** Changes when a change of the request's frames was refused: the stepper stands on the true total again. */
    resync?: number;
  }>(),
  { column: true, resync: 0 },
);

defineEmits<{
  /** The × was pressed. */
  cancel: [view: RowView];
  /** The stepper's total changed (a press of − or +, or a typed number): the request is to have this many frames. */
  count: [view: RowView, total: number];
  /** The skip button was pressed: finish the running job's frame from the steps done so far. */
  skip: [view: RowView];
  /** The second button (a failure's «Прибрати», a leftover's delete) was pressed. */
  remove: [view: RowView];
  /** The retry button of a failed download was pressed. */
  retry: [view: RowView];
  /** A row that unfolds (a model's files) was pressed. */
  toggle: [key: string];
  /** The «чекає модель» link was pressed: the popover closes and the memory window opens. */
  memory: [];
}>();

/** The frames stepper's props, the same on a one-line row (in the count's place) and on a row with a state line (at its end); null without a count. */
const stepper = computed(() => {
  const { count } = props.view;
  if (count === undefined) {
    return null;
  }
  const words = w().web.widgets.cTopBar.queue;
  return {
    modelValue: count.total,
    label: words.framesInRequest,
    lessLabel: words.lessFrames,
    moreLabel: words.moreFrames,
    min: props.frozen ? count.total : count.min,
    max: props.frozen ? count.total : count.max,
    prefix: `${String(count.made)}/`,
    inert: props.frozen || undefined,
  };
});

const who = ref<HTMLElement | null>(null);
const prompt = ref<HTMLElement | null>(null);
const clipped = ref(false);

/** The prompt's hint appears only while the line is cut (or the title says more than the line); measured after every render of the row's words. */
function measureClip(): void {
  clipped.value = isCut(prompt.value);
}
onMounted(measureClip);
onUpdated(measureClip);
</script>

<template>
  <li
    class="c-queue-row"
    :class="{
      'c-queue-row_frozen': frozen,
      'c-queue-row_wait': view.state === '',
      'c-queue-row_work': view.bar !== null || (view.state !== '' && view.count !== undefined),
      'c-queue-row_fold': view.fold !== null,
      'c-queue-row_remove': view.remove !== undefined && !frozen,
      'c-queue-row_skip': view.skip === true && !frozen,
      'c-queue-row_plain': !column,
    }"
    tabindex="-1"
    :aria-expanded="view.fold === null ? undefined : view.fold === 'open'"
    data-queue-row
    :data-key="view.key"
    :data-kind="view.kind"
    :data-scope="view.scope"
    :data-popover-initial-key="first ? '' : undefined"
    @click="view.fold !== null && $emit('toggle', view.key)"
  >
    <span class="c-queue-row__line">
      <c-icon
        v-if="view.whatIcon"
        class="c-queue-row__mark c-queue-row__hang"
        :name="view.whatIcon"
      />
      <c-icon
        v-if="view.fold !== null"
        class="c-queue-row__mark c-queue-row__hang"
        :name="view.fold === 'open' ? 'chevron-down' : 'chevron-right'"
        data-testid="queue-row-fold"
      />
      <c-queue-thumb class="c-queue-row__thumb" :frame="view.thumb" />
      <span class="c-queue-row__what">
        <span ref="prompt" class="c-queue-row__prompt">{{ view.text }}</span>
        <c-tooltip
          :target="prompt"
          :text="clipped || view.title !== view.text ? view.title : ''"
          :lines="4"
        />
      </span>
      <span
        v-if="view.icon"
        ref="who"
        class="c-queue-row__who"
        role="img"
        :aria-label="view.authorHint"
      >
        <c-icon class="c-queue-row__mark" :name="view.icon" />
        <c-tooltip :target="who" :text="view.authorHint" />
      </span>
      <span
        class="c-queue-row__count"
        :class="{ 'c-queue-row__count_step': view.count !== undefined }"
      >
        <template v-for="(part, i) in view.meta" :key="i">
          <c-divider v-if="i > 0" class="c-queue-row__sep" variant="vertical" />
          <span :class="{ 'c-queue-row__project': i === 0 && view.meta.length > 1 }"
            ><c-queue-word :text="part" @memory="$emit('memory')"
          /></span>
        </template>
        <template v-if="stepper !== null && view.cancellable && view.state === ''">
          <c-divider v-if="view.meta.length > 0" class="c-queue-row__sep" variant="vertical" />
          <c-stepper
            :key="resync"
            class="c-queue-row__stepper"
            v-bind="stepper"
            bare
            settled
            off-tab
            data-testid="queue-row-count"
            @update:model-value="$emit('count', view, $event)"
          />
        </template>
      </span>
    </span>
    <span v-if="view.state !== ''" class="c-queue-row__state">
      <span class="c-queue-row__state-word"
        ><c-queue-word :text="view.state" @memory="$emit('memory')"
      /></span>
      <template v-for="(part, i) in view.detail" :key="i">
        <c-divider class="c-queue-row__sep" variant="vertical" />
        <span class="c-queue-row__detail">{{ part }}</span>
      </template>
      <c-stepper
        v-if="stepper !== null && view.cancellable"
        :key="resync"
        class="c-queue-row__stepper c-queue-row__stepper_state"
        v-bind="stepper"
        bare
        settled
        off-tab
        data-testid="queue-row-count"
        @update:model-value="$emit('count', view, $event)"
      />
    </span>
    <c-icon-button
      v-if="!frozen && view.skip === true"
      class="c-queue-row__cancel c-queue-row__skip"
      icon="play"
      :label="skipJobWord()"
      tabindex="-1"
      data-testid="queue-row-skip"
      @click.stop="$emit('skip', view)"
    />
    <c-icon-button
      v-if="!frozen && view.retry !== undefined"
      class="c-queue-row__cancel"
      icon="restart"
      :label="view.retry"
      tabindex="-1"
      data-testid="queue-row-retry"
      @click.stop="$emit('retry', view)"
    />
    <c-icon-button
      v-else-if="!frozen && view.cancellable"
      class="c-queue-row__cancel"
      icon="close"
      :label="view.cancelLabel"
      :kbd="shortcutKeys('queue.cancel-row')"
      tabindex="-1"
      @click.stop="$emit('cancel', view)"
    />
    <c-icon-button
      v-if="!frozen && view.remove !== undefined"
      class="c-queue-row__cancel c-queue-row__remove"
      :icon="view.remove.icon"
      :label="view.remove.label"
      tabindex="-1"
      data-testid="queue-row-remove"
      @click.stop="$emit('remove', view)"
    />
    <c-progress
      v-if="view.bar !== null"
      class="c-queue-row__bar"
      :value="view.bar === 'indeterminate' ? null : view.bar.fraction"
      :label="view.text"
      data-testid="queue-row-bar"
    />
  </li>
</template>

<style lang="sass" scoped>
// the text column starts a gutter in from the row's edge: ✦ hangs in it, so every prompt starts at one x
$gutter: size(icon-sm) + space(1)
$hang: -$gutter

// one row: who, what and how many on the first line, the state on the second, the × on the right; a «Далі» row
// has no state (its section head says it), so it is one 32 px line
.c-queue-row
  position: relative
  display: grid
  grid-template-columns: minmax(0, 1fr) size(icon-btn)
  grid-template-areas: 'line cancel' 'state cancel'
  align-content: center
  column-gap: space(1)
  height: size(queue-row)
  overflow: hidden
  padding: 0 space(1) 0 $hung-text-start
  +squircle(sm)
  +transition(background-color)
  // the phone's sheet: the text column and the × box stand on the sheet's gutter (16) at both edges
  +phone
    grid-template-columns: minmax(0, 1fr) size(touch-target)
    height: size(queue-row-sheet)
    padding-inline: space(4)
  +hover-layer
  // focus is a ring, not the hover's fill: with the pointer on another row two rows never look selected (Del acts on the focused one)
  &:focus-visible
    +focus-ring(true)
    background: var(--row-hover)

.c-queue-row__line
  position: relative
  display: flex
  grid-area: line
  // the prompt and the count share one text baseline (centring their boxes left it half a pixel apart)
  align-items: baseline
  gap: space(2)
  min-width: 0
  height: lh(1)

// the × track (icon-btn) is taller than the 32 px row and centred on it; the line centres in that track, so text and × share a centre
.c-queue-row_wait
  grid-template-areas: 'line cancel'
  height: size(queue-row-wait)
  .c-queue-row__line
    align-self: center
  +phone
    height: size(queue-row-sheet)

// a row with a second button (a failed or stopped download: retry or resume, then remove) has a second × track; such a row is one line
.c-queue-row_remove
  grid-template-columns: minmax(0, 1fr) size(icon-btn) size(icon-btn)
  grid-template-areas: 'line cancel remove'
  +phone
    grid-template-columns: minmax(0, 1fr) size(touch-target) size(touch-target)

// a row of what runs (a bar, or the stepper on its state line) grows to its lines: its buttons stand on the first line, the state line
// (with the stepper at its end) and the bar run to the row's end under it, a step apart
.c-queue-row_work
  grid-template-areas: 'line cancel' 'state state' 'bar bar'
  row-gap: space(1)
  height: auto
  padding-block: space(1)
  +phone
    height: auto
  .c-queue-row__line
    align-self: center

// a running row that can end its frame early has a track for the skip button ahead of the ×
.c-queue-row_skip
  grid-template-columns: minmax(0, 1fr) size(icon-btn) size(icon-btn)
  grid-template-areas: 'line skip cancel' 'state skip cancel'
  +phone
    grid-template-columns: minmax(0, 1fr) size(touch-target) size(touch-target)
  &.c-queue-row_work
    grid-template-areas: 'line skip cancel' 'state state state' 'bar bar bar'

// the phone's row of a sheet where no row draws a ×: no column is kept for it, so the text and the bar run to the gutter
.c-queue-row_plain
  +phone
    grid-template-columns: minmax(0, 1fr)
    grid-template-areas: 'line' 'state'
    &.c-queue-row_wait
      grid-template-areas: 'line'
    &.c-queue-row_work
      grid-template-areas: 'line' 'state' 'bar'

// a group row (a model with several files) unfolds when pressed; its chevron hangs where ✦ would
.c-queue-row_fold
  cursor: pointer

// ✦ hangs in the left padding, on the first line's centre line
.c-queue-row__hang
  +sheet-mark($hang)

// a post-processing row's source frame hangs one gap off the text column
.c-queue-row__thumb
  +sheet-mark(-(size(thumb) + space(1)))

// the terminal of a request from the CLI, at the 16 px text-icon size like ✦, in the trailing meta (never before the prompt)
.c-queue-row__who
  display: inline-flex
  flex: none
  align-items: center
  align-self: center

// what the row is; the terminal and ✦ are 16 px marks, so they do not overhang the 16 px line
.c-queue-row__what
  display: flex
  flex: 1
  align-items: center
  gap: space(1)
  min-width: 0

.c-queue-row__mark
  width: size(icon-sm)
  height: size(icon-sm)
  +tone(2, icon)

.c-queue-row__prompt
  flex: 1
  min-width: 0
  +text(label, 1)
  +truncate

.c-queue-row__count
  display: inline-flex
  flex: none
  align-items: center
  justify-content: flex-end
  font-variant-numeric: tabular-nums
  +text(label, 2)

// a row with the frames stepper: the stepper is a control as tall as the row's × (a touch target on the phone), centred on the line
.c-queue-row__count_step
  align-self: center

// the stepper in a row: no cell room of its own (the row spaces it), its buttons at the row's control height; the parent's class in front outranks the stepper's scoped rule
.c-queue-row .c-queue-row__stepper
  --stepper-h: #{size(icon-btn)}
  min-height: 0
  padding: 0
  cursor: default
  +phone
    --stepper-h: #{size(touch-target)}

.c-queue-row__project
  max-width: size(queue-project-w)
  +truncate

.c-queue-row__sep
  margin: 0 space(2)

// a download row: the file's name keeps its room and the repo (the first part of the meta) gives way first; the full name and
// the repo stay in the hover. The name sizes to its text and shrinks only once the meta has shrunk to the size
.c-queue-row[data-kind='download']
  .c-queue-row__what
    flex: 1 1 auto
  .c-queue-row__prompt
    flex: 0 1 auto
  .c-queue-row__count
    flex: 0 100 auto
    min-width: 0
    white-space: nowrap
  .c-queue-row__project
    flex: 0 1 auto
    min-width: 0

// the state, then the job's model and project after vertical hairlines; the state keeps its words, the rest give way first
.c-queue-row__state
  grid-area: state
  display: flex
  align-items: center
  min-width: 0
  font-variant-numeric: tabular-nums
  +text(label, 3)

.c-queue-row__state-word
  flex: 0 0 auto
  max-width: 100%
  +truncate

.c-queue-row__detail
  flex: 0 1 auto
  min-width: 0
  +truncate
  // the line's items stand apart from the stepper at its end
  margin-right: space(3)

// the stepper of the request in work ends its state line, its buttons at the small control height (a touch target on the phone)
.c-queue-row .c-queue-row__stepper_state
  --stepper-h: #{size(icon-btn-sm)}
  flex: none
  margin-left: auto
  +phone
    --stepper-h: #{size(touch-target)}

// the × takes no room at rest: with a pointer it slides in on hover and focus and the text gives way; a touch screen has no hover, so it is always there
// centred on the row: the two lines it spans are not the row's whole height
.c-queue-row__cancel
  grid-area: cancel
  align-self: center
  +transition(max-width, opacity, background-color, color)
  // a 44 px touch target (the row is 44 px high)
  +phone
    width: size(touch-target)
    height: size(touch-target)

// the second button's own track: written after the × rule, which would otherwise put it on the × track too
.c-queue-row__remove
  grid-area: remove

// the skip button's track, ahead of the × (same rule: written after it)
.c-queue-row__skip
  grid-area: skip

+can-hover()
  .c-queue-row,
  .c-queue-row_remove
    grid-template-columns: minmax(0, 1fr) auto
    column-gap: 0
  .c-queue-row_remove,
  .c-queue-row_skip
    grid-template-columns: minmax(0, 1fr) auto auto
  .c-queue-row__cancel
    max-width: 0
    overflow: hidden
    opacity: 0
    pointer-events: none
  .c-queue-row:hover .c-queue-row__cancel,
  .c-queue-row:focus-within .c-queue-row__cancel
    max-width: size(touch-target)
    opacity: 1
    pointer-events: auto

// the bar of what runs, under its state line, to the row's end
.c-queue-row__bar
  grid-area: bar

// the event stream is lost: what is shown may be stale, so it steps back to the third tone
.c-queue-row_frozen .c-queue-row__mark
  +tone(3, icon)

.c-queue-row_frozen .c-queue-row__prompt,
.c-queue-row_frozen .c-queue-row__count
  +tone(3)
</style>
