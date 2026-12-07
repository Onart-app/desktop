<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { keyTable } from '../../../shared/lib/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';

import type { Vote } from '@onart/contracts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/** The shortcuts of the two votes, kept out of the template. */
const KEYS = keyTable({ like: 'frame.like', dislike: 'frame.dislike' });

/**
 * `<c-preview-votes :vote :scrim @like @dislike />` — the open frame's votes: the like and the dislike, a toggle
 * each, in one group at the stage footer's left edge (the stage's `votes` slot). The default slot holds whatever toggle
 * joins them (the «Обране» star), after the dislike. `scrim` is the stage's: the buttons take the scrim fill while
 * the footer floats over a zoomed picture. `mark` stands before the buttons in a comparison, one group per frame. The buttons only say what was asked; the preview does it.
 */
defineProps<{
  vote: Vote | undefined;
  /** The comparison's letter («A», «B»): the group is marked and named for its frame. */
  mark?: string;
  /** The footer floats over a zoomed picture: the buttons take the scrim. */
  scrim?: boolean;
}>();
const emit = defineEmits<{
  like: [];
  dislike: [];
}>();
</script>

<template>
  <div
    class="c-preview-votes"
    role="group"
    :aria-label="mark === undefined ? t().rating : t().ratingOf(mark)"
    data-testid="preview-votes"
  >
    <span v-if="mark !== undefined" class="c-preview-votes__mark" aria-hidden="true">{{
      mark
    }}</span>
    <c-icon-button
      icon="thumb-up"
      :label="t().like"
      :kbd="KEYS.like"
      :pressed="vote === 'like'"
      :scrim="scrim"
      @click="emit('like')"
    />
    <c-icon-button
      icon="thumb-down"
      :label="t().dislike"
      :kbd="KEYS.dislike"
      :pressed="vote === 'dislike'"
      :scrim="scrim"
      @click="emit('dislike')"
    />
    <slot />
  </div>
</template>

<style lang="sass" scoped>
.c-preview-votes
  display: flex
  align-items: center
  gap: space(1)

// the frame's letter, tertiary beside the buttons; a fixed width so A and B line up
.c-preview-votes__mark
  min-width: exception(keycap)
  text-align: center
  +text(hint)
</style>
