<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { CFacts, CIcon, CIconButton, CProgress } from '../../../shared/ui/index.ts';

import type { TransferLine } from '../transfer-view.ts';

/**
 * `<c-act-row :title :facts :line :reveal @reveal><c-button …/></c-act-row>` — a row of one act: its title over its facts at the left, the act's button (the slot) at the right; on the phone the
 * button stands under them, at the right (with `fit`, only where the words and the button do not fit one row). The line of the last act runs across the row's foot: the bar with its figures while the act runs, then how it ended — a check or an alert with the words, which
 * wrap where a path is long, and «Показати в теці» at the line's end when the file lies on this PC (`reveal`, which asks the parent to show it). The parent places the row and owns the act.
 */
withDefaults(
  defineProps<{
    title: string;
    facts: readonly string[];
    /** What the last act left, or how far a running one is. */
    line?: TransferLine;
    /** The done line's file can be shown in its folder. */
    reveal?: boolean;
    /** The words and the act are short: on the phone they share one row while they fit, and stack only where they do not. */
    fit?: boolean;
  }>(),
  { line: () => ({ kind: 'none' }), reveal: false, fit: false },
);
const emit = defineEmits<{ reveal: [] }>();
</script>

<template>
  <div class="c-act-row" :class="{ 'c-act-row--fit': fit }">
    <div class="c-act-row__main">
      <span class="c-act-row__title">{{ title }}</span>
      <c-facts class="c-act-row__facts" :parts="facts" wrap />
    </div>
    <div class="c-act-row__acts"><slot /></div>
    <div v-if="line.kind === 'progress'" class="c-act-row__more" role="status">
      <c-progress :value="line.value" :label="line.step" />
      <div class="c-act-row__progress">
        <span class="c-act-row__step">{{ line.step }}</span>
        <c-facts :parts="[line.figures, ...(line.percent === '' ? [] : [line.percent])]" />
      </div>
    </div>
    <div
      v-else-if="line.kind !== 'none'"
      class="c-act-row__more c-act-row__result"
      :role="line.kind === 'failed' ? 'alert' : 'status'"
      :data-testid="`act-row-${line.kind}`"
    >
      <span class="c-act-row__said">
        <span class="c-act-row__mark">
          <c-icon
            :class="line.kind === 'failed' ? 'c-act-row__bad' : 'c-act-row__good'"
            :name="line.kind === 'failed' ? 'alert' : 'check'"
          />
        </span>
        <span class="c-act-row__text">{{ line.text }}</span>
      </span>
      <c-icon-button
        v-if="line.kind === 'done' && reveal"
        class="c-act-row__reveal"
        icon="folder-eye"
        :label="w().web.features.frameActions.rows.reveal"
        data-testid="act-row-reveal"
        @click="emit('reveal')"
      />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the title and its fact on the left, the act on the right, the line of the last act across the row's foot
.c-act-row
  display: grid
  grid-template-columns: minmax(0, 1fr) auto
  align-items: center
  gap: space(2) space(3)
  min-width: 0
  +page-padding
  +phone
    grid-template-columns: minmax(0, 1fr)
    row-gap: space(3)

.c-act-row__main
  display: flex
  flex-direction: column
  min-width: 0

.c-act-row__title
  +text(value)

.c-act-row__facts
  +text(label)

.c-act-row__acts
  display: flex
  align-items: center
  gap: space(2)
  +phone(justify-content, flex-end)

// the short row on the phone: the words and the act part only where they do not fit one line, the act then at the right
.c-act-row--fit
  +phone
    display: flex
    flex-wrap: wrap
    row-gap: space(3)
    .c-act-row__main
      flex: 1 1 auto
    .c-act-row__acts
      flex: 1 0 auto
    .c-act-row__more
      flex: 1 0 100%

.c-act-row__more
  grid-column: 1 / -1
  display: flex
  flex-direction: column
  gap: space(2)

.c-act-row__progress
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  +text(hint)

.c-act-row__step
  +tone(2)

// the result: its mark and words (4 apart), then «Показати в теці» (8 on) flush right on the row's trailing line
.c-act-row__result
  flex-direction: row
  align-items: flex-start
  gap: space(2)
  +text(label)

// a long text wraps under its first line: the mark, the first line and «Показати в теці» share the height of that button, so they stand on one line
.c-act-row__said
  display: flex
  flex: 1
  align-items: flex-start
  gap: space(1)
  min-width: 0

.c-act-row__mark
  display: flex
  flex: none
  align-items: center
  height: size(icon-btn)

.c-act-row__text
  flex: 1
  min-width: 0
  overflow-wrap: anywhere

.c-act-row__text::first-line
  line-height: size(icon-btn)

.c-act-row__reveal
  flex: none

.c-act-row__good
  flex: none
  color: signal(success)

.c-act-row__bad
  flex: none
  +alert-icon
</style>
