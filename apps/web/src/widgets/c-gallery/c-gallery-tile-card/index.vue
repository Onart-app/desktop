<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, nextTick, onMounted, ref, watch } from 'vue';

import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CDivider, CIcon, CKbd } from '../../../shared/ui/index.ts';

import type { FrameCard } from '../../../entities/frame/index.ts';

/**
 * `<c-gallery-tile-card :card />` — the body of a tile's hint (`c-tooltip` with `card`): the file name (and, where the view tells it, the
 * project and the trash's source), a hairline across the whole card, one row of cells split by vertical hairlines — each an icon and its
 * value, no label: the model (at the left of the width left, cut with «…»), the ratio and the steps (each as wide as its value, centred) —
 * a second hairline, and the prompt in up to three lines cut with «…» (all of it while `card.whole`).
 * While the prompt really is cut, its third line ends with «Розгорнути» and the `Shift` keycap, after the «…»: the cut is
 * read from the laid-out text when the card mounts and when its prompt changes, so a prompt that fits has no remark.
 * The file name's line ends with the date the shown picture was made (`card.date`, the meta tone). Under the cells, under a hairline of their own,
 * stands the chain of what was done to the frame since (`card.chain`): one cell a step, icon and words, from the left, wrapping to a
 * second line where the card runs out of room; the step that runs now (`working`) is last, in the meta tone.
 * A part there is none of is left out with its hairline, so the card has no hole: an imported picture has the name alone, a job with no profile name starts at the cells.
 */
const props = defineProps<{
  /** What the hint says (`frameTip`, `jobCard`). */
  card: FrameCard;
  /** A finger opened the card: a phone has no keys, so no «Розгорнути» Shift stands at the prompt's end (the viewer holds the whole prompt). */
  touch?: boolean | undefined;
}>();

const box = ref<HTMLElement | null>(null);
/** The clamp hides a line of the prompt. */
const cut = ref(false);
/** The remark stands: the clamp hides a line and the card does not show the whole prompt. */
const remarked = computed(() => cut.value && !props.card.whole && props.touch !== true);
/** `cut` was read from a clamped text (not while the card showed the whole prompt). */
let known = false;

/** Reads whether the clamp hides a line: the text is taller than its box. Only while the text is clamped. */
function measure(): void {
  const el = box.value;
  if (el === null || props.card.whole) {
    return;
  }
  cut.value = el.scrollHeight > el.clientHeight + 1;
  known = true;
}

/** Starts the reading over, with the remark off the line so it cannot make a fitting text look cut. */
function remeasure(): void {
  cut.value = false;
  known = false;
  void nextTick(measure);
}

onMounted(measure);
watch(() => props.card.prompt, remeasure);
watch(
  () => props.card.whole,
  (whole) => {
    if (!whole && !known) {
      remeasure();
    }
  },
);
</script>

<template>
  <div class="c-gallery-tile-card" data-testid="tile-card">
    <div v-if="card.head.length > 0" class="c-gallery-tile-card__head">
      <span class="c-gallery-tile-card__title">
        <span class="c-gallery-tile-card__line">{{ card.head[0] }}</span>
        <span v-if="card.date" class="c-gallery-tile-card__date" data-testid="tile-card-date">{{
          card.date
        }}</span>
      </span>
      <span
        v-for="(line, i) in card.head.slice(1)"
        :key="i"
        class="c-gallery-tile-card__line c-gallery-tile-card__line_minor"
        >{{ line }}</span
      >
    </div>
    <template v-if="card.cells.length > 0">
      <c-divider v-if="card.head.length > 0" variant="zone" />
      <div class="c-gallery-tile-card__cells" data-testid="tile-card-cells">
        <span v-for="cell in card.cells" :key="cell.icon" class="c-gallery-tile-card__cell">
          <c-icon :name="cell.icon" />
          <span class="c-gallery-tile-card__value">{{ cell.value }}</span>
        </span>
      </div>
    </template>
    <template v-if="card.chain.length > 0">
      <c-divider v-if="card.head.length > 0 || card.cells.length > 0" variant="zone" />
      <div class="c-gallery-tile-card__steps" data-testid="tile-card-chain">
        <span
          v-for="(step, i) in card.chain"
          :key="i"
          class="c-gallery-tile-card__cell c-gallery-tile-card__step"
          :class="{ 'c-gallery-tile-card__step_working': step.working }"
        >
          <c-icon :name="step.icon" />
          <span class="c-gallery-tile-card__value">{{ step.value }}</span>
        </span>
      </div>
    </template>
    <template v-if="card.prompt !== ''">
      <c-divider variant="zone" />
      <div
        class="c-gallery-tile-card__prompt"
        :class="{ 'c-gallery-tile-card__prompt_whole': card.whole }"
        data-testid="tile-card-prompt"
      >
        <p ref="box" class="c-gallery-tile-card__prompt-text">
          <span
            class="c-gallery-tile-card__flow"
            :class="{ 'c-gallery-tile-card__flow_cut': remarked }"
            ><span v-if="remarked" class="c-gallery-tile-card__remark"
              >{{ w().common.expand }} <c-kbd :keys="shortcutKeys('gallery.whole-prompt')" /></span
            >{{ card.prompt }}</span
          >
        </p>
      </div>
    </template>
  </div>
</template>

<style lang="sass" scoped>
.c-gallery-tile-card
  min-width: 0

// the head and the prompt share the block's inset
.c-gallery-tile-card__head,
.c-gallery-tile-card__prompt
  padding: space(2) space(3)

.c-gallery-tile-card__head
  display: flex
  flex-direction: column
  +text(label, 1)

// the file name and, at the right end of its line, the date
.c-gallery-tile-card__title
  display: flex
  justify-content: space-between
  align-items: baseline
  gap: space(3)

.c-gallery-tile-card__line
  min-width: 0
  overflow-wrap: anywhere

// a file name is no prose: it breaks where its line ends, not at its first hyphen
.c-gallery-tile-card__title .c-gallery-tile-card__line
  word-break: break-all

// the project's and the trash's lines under the name are the minor ones
.c-gallery-tile-card__line_minor
  +tone(2)

// the meta tone, tabular figures, never wrapped: the date holds the line's right edge
.c-gallery-tile-card__date
  flex: none
  white-space: nowrap
  font-variant-numeric: tabular-nums
  +tone(3)

// the house's cell row: a hairline between neighbours; the first cell (the model) takes the width left, the others hold their content
.c-gallery-tile-card__cells
  +cell-row(null, 0, 3)
  grid-template-columns: minmax(0, 1fr)
  grid-auto-flow: column
  grid-auto-columns: auto

.c-gallery-tile-card__cell
  display: flex
  align-items: center
  justify-content: center
  gap: space(2)
  min-width: 0
  padding: space(2) space(3)
  +text(label, 1)
  white-space: nowrap
  // the model takes the width left and stands at its left; the ratio and the steps are as wide as their values
  &:first-child
    justify-content: flex-start

.c-gallery-tile-card__cell :deep(.c-icon)
  flex: none
  +tone(2, icon)

.c-gallery-tile-card__value
  min-width: 0
  overflow: hidden
  text-overflow: ellipsis
  font-variant-numeric: tabular-nums

// the steps: the cells' form again, each as wide as its words from the left; past the card's width they wrap, and a cell that starts a
// wrapped line hides its hairline past the edge
.c-gallery-tile-card__steps
  display: flex
  flex-wrap: wrap
  overflow: hidden

.c-gallery-tile-card__step
  flex: none
  margin-left: -(size(hairline))
  +hairline(left)
  &:first-child
    justify-content: center

// the step that runs now: its words and its icon in the meta tone
.c-gallery-tile-card__step_working
  +tone(3)

.c-gallery-tile-card__step_working :deep(.c-icon)
  +tone(3, icon)

// the prompt folds to one flow and is cut at the third line; with Shift it keeps its own lines and is whole
// the padding sits on the box and the clamp on the text inside it: a clamp on a padded element shows the next line under the «…»
.c-gallery-tile-card__prompt-text
  margin: 0
  overflow-wrap: anywhere
  +text(label, 2)
  +line-clamp(3)

// the height of the two lines above the remark
$remark-room: lh(1) * 2

// the clamp's box lays its children out as flex items, where a float does nothing: the flow inside it is one block, so the remark can float
// at the right of the third line, and the clamp's «…» lands before it. A tall empty float of two lines holds the remark's place under it
.c-gallery-tile-card__flow
  display: block

.c-gallery-tile-card__flow_cut::before
  content: ''
  float: right
  height: $remark-room

.c-gallery-tile-card__remark
  float: right
  clear: right
  margin-left: space(2)
  white-space: nowrap
  +tone(3)

.c-gallery-tile-card__prompt_whole .c-gallery-tile-card__prompt-text
  display: block
  white-space: pre-line
</style>
