<script setup lang="ts">
import { computed } from 'vue';

import { rangeWithChoice } from '../../../entities/diffusion/index.ts';
import { profileCfg, useComposer, useDraftStore } from '../../../features/compose/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CField, CIconButton, CSlider } from '../../../shared/ui/index.ts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * «Кроки | Сила промту» and «Сид»: the two-in-one sliders as cells of a row (each
 * carries a notch at the profile's own number, which is also where its reset goes; cfg's reset follows the
 * negative's state; a typed cfg or step count is held to the model's own range, as a typed side is held to its limits; a model whose cfg cannot change — range min = max — has no «Сила промту» cell and leaves
 * the steps slider the whole row; one whose step count cannot change has no «Кроки» cell, and with both fixed the row is not drawn
 * and the seed row stands first), and the seed as a cell of its own row — a typed value with the lock in the trailing slot.
 * A closed lock and a secondary-tone number is a fixed seed; an open lock is a random one and the cell says «випадковий»
 * (the seed last used waits behind the lock: closing it fixes that number). Typing digits fixes the seed;
 * emptying the cell lets it go. The lock's tooltip names the action it does; while there is no seed to fix the lock
 * refuses (`aria-disabled`) and its tooltip is the fact «Ще немає сиду». The row never stacks;
 * the cell at the body's right edge ends at `--scroll-pad-end` (the panel's stable scroll gutter).
 */
const composer = useComposer();
const draft = useDraftStore();

const profileSteps = computed(() => composer.choice.value?.values.steps);

/** The steps range, or null for a model whose step count is fixed — range min = max (then the cell is not drawn). */
const steps = computed(() => rangeWithChoice(composer.info.value?.steps));

/** The cfg range, or null for a model whose cfg cannot change (then the cell is not drawn). */
const cfg = computed(() => rangeWithChoice(composer.info.value?.cfg));
const profileCfgValue = computed(() =>
  composer.choice.value === undefined
    ? undefined
    : profileCfg(composer.choice.value, draft.negativeOn),
);

// a random seed shows the word in the placeholder, never the number last drawn (it waits behind the lock); a fixed one shows its number
const seedText = computed({
  get: () => (draft.seedFixed ? draft.seed : ''),
  set: (value: string) => {
    draft.seed = value.replaceAll(/\D/g, '');
    draft.seedFixed = draft.seed !== '';
  },
});

/** No seed yet: nothing to fix, so the lock refuses and says why (it stays focusable, so the tooltip speaks). */
const empty = computed(() => !draft.seedFixed && draft.seed === '');
const lockLabel = computed(() => {
  if (empty.value) {
    return t().noSeedYet;
  }
  return draft.seedFixed ? t().makeRandom : t().fixSeed;
});

/** The lock closes on the seed shown, and opens to random; an empty field has nothing to fix. */
function toggleLock(): void {
  draft.seedFixed = draft.seedFixed ? false : draft.seed !== '';
}
</script>

<template>
  <div v-if="composer.info.value" class="c-tuning-cells">
    <div v-if="steps || cfg" class="c-tuning-cells__row">
      <div v-if="steps" class="c-tuning-cells__cell" :class="{ 'c-tuning-cells__cell_wide': !cfg }">
        <c-slider
          v-model="draft.steps"
          :label="w().web.entities.frame.params.steps"
          :min="steps.min"
          :max="steps.max"
          :default-value="profileSteps"
          :notch="profileSteps"
        />
      </div>
      <div
        v-if="cfg"
        class="c-tuning-cells__cell"
        :class="steps ? 'c-tuning-cells__cell_next' : 'c-tuning-cells__cell_wide'"
      >
        <c-slider
          v-model="draft.cfg"
          :label="w().web.entities.frame.params.cfg"
          :min="cfg.min"
          :max="cfg.max"
          :step="cfg.step"
          :default-value="profileCfgValue"
          :notch="profileCfgValue"
        />
      </div>
    </div>
    <c-field
      v-model="seedText"
      class="c-tuning-cells__seed"
      :label="w().web.entities.frame.params.seed"
      :placeholder="t().random"
      cell
      numeric
      :muted="draft.seedFixed"
      :clearable="false"
    >
      <template #trailing>
        <c-icon-button
          quiet
          icon="lock-open"
          :label="lockLabel"
          :aria-disabled="empty ? 'true' : undefined"
          :pressed="draft.seedFixed"
          @click="toggleLock"
        />
      </template>
    </c-field>
  </div>
</template>

<style lang="sass" scoped>
.c-tuning-cells
  min-width: 0

.c-tuning-cells__row
  display: grid
  +cell-tracks
  +hairline(top)

.c-tuning-cells__cell
  padding: space(3) space(4)

.c-tuning-cells__cell_wide
  grid-column: 1 / -1
  padding-right: var(--scroll-pad-end, #{space(4)})

// the column line is a layer of the cell, not its paint: both cells stay plain wrappers of one slider each, so the row's boxes
// (`rig rows`) are the two sliders, of one height
.c-tuning-cells__cell_next
  position: relative
  padding-right: var(--scroll-pad-end, #{space(4)})
  &::before
    content: ''
    position: absolute
    top: 0
    bottom: 0
    left: 0
    width: size(hairline)
    background: var(--line)

// the lock is the trailing control: it ends at the body's right edge, like every other (--scroll-pad-end)
.c-tuning-cells__seed
  padding-right: var(--scroll-pad-end, #{space(4)})
  +hairline(top)

// while the seed is empty the lock refuses: the tertiary tone of a disabled control and no hover tint (ui-controls)
.c-tuning-cells__seed :deep(.c-icon-button[aria-disabled='true'])
  +still
  +tone(3, icon)
</style>
