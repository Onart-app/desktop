<script setup lang="ts">
import { onMounted, onUpdated, ref } from 'vue';

import { isCut, shortcutKeys } from '../../../../shared/lib/index.ts';
import { CDivider, CIcon, CIconButton, CProgress, CTooltip } from '../../../../shared/ui/index.ts';

import type { DownloadRow } from '../../downloads-labels.ts';

/**
 * `<c-downloads-row :view :frozen :first />` — one row of the downloads list (one list, no heads): line 1 is the name (a model and its
 * role; a long one is cut with «…» and the whole name is the tooltip), line 2 the state and its facts parted by thin vertical rules
 * («У черзі | 1,3GB», «Не вдалося | Бракує місця на диску»). The acts stand at the right, centred across both lines: × on a running or queued row, ↻ and × («Прибрати»)
 * on a failed one, ↻ «Продовжити» and the bin on a stopped one (each a 48 px target on the phone). The running row's bar lies under both lines across
 * the row's whole width. A model of several files (`view.fold`) hangs a chevron in the gutter and unfolds when pressed. The row takes focus by script so
 * the popover can walk the list; `first` marks the one that gets focus on open. While the event stream is lost (`frozen`) the row steps back to the third tone and draws no act.
 */
defineProps<{
  view: DownloadRow;
  /** The event stream is lost: the row may be stale, so nothing acts. */
  frozen: boolean;
  /** The popover focuses this row when it opens. */
  first: boolean;
}>();

defineEmits<{
  /** The × was pressed: the download stops. */
  stop: [view: DownloadRow];
  /** The ↻ was pressed: the failed or stopped download is queued again. */
  retry: [view: DownloadRow];
  /** The row's second act was pressed: a failure is dropped, a leftover is deleted after its question. */
  remove: [view: DownloadRow];
  /** A row that unfolds (a model's files) was pressed. */
  toggle: [key: string];
}>();

const name = ref<HTMLElement | null>(null);
const clipped = ref(false);

/** The tooltip carries the whole name only while the line is cut; measured after every render of the row's words. */
function measureClip(): void {
  clipped.value = isCut(name.value);
}
onMounted(measureClip);
onUpdated(measureClip);
</script>

<template>
  <li
    class="c-downloads-row"
    :class="{
      'c-downloads-row_frozen': frozen,
      'c-downloads-row_bar': view.bar !== null,
      'c-downloads-row_fold': view.fold !== null,
    }"
    tabindex="-1"
    :aria-expanded="view.fold === null ? undefined : view.fold === 'open'"
    data-queue-row
    :data-key="view.key"
    :data-kind="view.kind"
    :data-popover-initial-key="first ? '' : undefined"
    @click="view.fold !== null && $emit('toggle', view.key)"
  >
    <span class="c-downloads-row__text">
      <span class="c-downloads-row__line">
        <c-icon
          v-if="view.fold !== null"
          class="c-downloads-row__fold"
          :name="view.fold === 'open' ? 'chevron-down' : 'chevron-right'"
        />
        <span ref="name" class="c-downloads-row__name" data-testid="downloads-row-name">{{
          view.name
        }}</span>
        <c-tooltip :target="name" :text="clipped ? view.name : ''" :lines="4" />
      </span>
      <span class="c-downloads-row__facts" data-testid="downloads-row-facts">
        <template v-for="(part, i) in view.facts" :key="i">
          <c-divider v-if="i > 0" class="c-downloads-row__sep" variant="vertical" />
          <span class="c-downloads-row__fact">{{ part }}</span>
        </template>
      </span>
    </span>
    <span v-if="!frozen" class="c-downloads-row__acts">
      <c-icon-button
        v-if="view.retry !== undefined"
        class="c-downloads-row__act"
        icon="restart"
        :label="view.retry"
        tabindex="-1"
        data-testid="downloads-row-retry"
        @click.stop="$emit('retry', view)"
      />
      <c-icon-button
        v-if="view.stop !== undefined"
        class="c-downloads-row__act"
        icon="close"
        :label="view.stop"
        :kbd="shortcutKeys('queue.cancel-row')"
        tabindex="-1"
        data-testid="downloads-row-stop"
        @click.stop="$emit('stop', view)"
      />
      <c-icon-button
        v-if="view.remove !== undefined"
        class="c-downloads-row__act"
        :icon="view.remove.icon"
        :label="view.remove.label"
        tabindex="-1"
        data-testid="downloads-row-remove"
        @click.stop="$emit('remove', view)"
      />
    </span>
    <c-progress
      v-if="view.bar !== null"
      class="c-downloads-row__bar"
      :value="view.bar"
      :label="view.name"
      data-testid="downloads-row-bar"
    />
  </li>
</template>

<style lang="sass" scoped>
// the text column starts a gutter in from the row's edge, where the chevron hangs, so every name starts at one x (as the queue's rows)
$gutter: size(icon-sm) + space(1)

// two lines of text with the acts at the right, centred across both; the bar, when there is one, is a second grid row across the whole width.
// The row's edges carry no padding (the bar runs across them): the text column takes the gutter through its start mixin, and the ends
// of the grid are tracks of their own (the end inset after the acts, a 4 px track under the bar)
.c-downloads-row
  position: relative
  display: grid
  grid-template-columns: minmax(0, 1fr) auto space(1)
  grid-template-rows: size(queue-row)
  grid-template-areas: 'text acts end'
  align-items: center
  +squircle(sm)
  +transition(background-color)
  // the phone's sheet: the acts' boxes end on the sheet's gutter (16)
  +phone
    grid-template-columns: minmax(0, 1fr) auto space(4)
  +hover-layer
  // focus is a ring, not the hover's fill: with the pointer on another row two rows never look selected (Del acts on the focused one)
  &:focus-visible
    +focus-ring(true)
    background: var(--row-hover)

.c-downloads-row_bar
  grid-template-rows: size(queue-row) auto space(1)
  grid-template-areas: 'text acts end' 'bar bar bar' 'tail tail tail'

.c-downloads-row_fold
  cursor: pointer

.c-downloads-row__text
  grid-area: text
  display: flex
  flex-direction: column
  min-width: 0
  +sheet-text-start

.c-downloads-row__line
  position: relative
  display: flex
  align-items: center
  min-width: 0

// the chevron hangs in the gutter on the PC, and stands before the name on the phone
.c-downloads-row__fold
  width: size(icon-sm)
  height: size(icon-sm)
  +sheet-mark(-$gutter)
  +tone(2, icon)

.c-downloads-row__name
  min-width: 0
  +text(body)
  +truncate

// the state, then its facts after thin vertical rules; the state keeps its words, the rest give way first
.c-downloads-row__facts
  display: flex
  align-items: center
  gap: space(2)
  min-width: 0
  font-variant-numeric: tabular-nums
  +text(hint)

.c-downloads-row__fact
  flex: 0 1 auto
  min-width: 0
  +truncate
  &:first-child
    flex: none

.c-downloads-row__sep
  flex: none

.c-downloads-row__acts
  grid-area: acts
  display: flex
  align-items: center

// a 48 px target on the phone
.c-downloads-row__act
  +phone
    width: size(touch-target)
    height: size(touch-target)

// the bar of the download that runs: under both lines, across the row's whole width
.c-downloads-row__bar
  grid-area: bar
  align-self: start

// the event stream is lost: what is shown may be stale, so it steps back to the third tone
.c-downloads-row_frozen
  .c-downloads-row__name
    +tone(3)
  .c-downloads-row__fold
    +tone(3, icon)
</style>
