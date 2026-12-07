<script setup lang="ts">
import { computed } from 'vue';

import {
  favoriteLabel,
  frameActionWords,
  HOLD_WORDS,
} from '../../../features/frame-actions/index.ts';
import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';
import CPreviewVotes from '../c-preview-votes/index.vue';

import type { CompareSide, SideAct } from '../use-compare-sides.ts';
import type { FrameHold } from '../../../features/frame-actions/index.ts';
import type { Vote } from '@onart/contracts';

/** The trash button's words: the menu's own row, so the two never differ. */
const trash = () => frameActionWords('trash');

/**
 * `<c-preview-stage-votes :comparing :vote :favorite :against-vote :against-favorite :scrim @like @dislike @favorite @side />` — what the
 * stage's `votes` slot holds: for one frame its votes and the «Обране» star; in a comparison one group per frame, marked A and B: the
 * votes, the star and «У кошик», each reporting `side` with its side and what it asks. `scrim` is the stage's: the buttons take the scrim fill
 * while the footer floats over a zoomed picture. The buttons only say what was asked; the preview does it.
 */
const props = defineProps<{
  /** Two frames are compared: a group of votes for each, and no star. */
  comparing: boolean;
  /** The open frame's vote (A in a comparison). */
  vote: Vote | undefined;
  /** The open frame (A in a comparison) is in «Обране». */
  favorite: boolean;
  /** The comparison's second frame's vote. */
  againstVote: Vote | undefined;
  /** The comparison's second frame is in «Обране». */
  againstFavorite?: boolean;
  /** What holds each side's frame now (`useFrameHolds`): its «У кошик» stays and is refused with the words. Default none. */
  held?: { a: FrameHold | null; b: FrameHold | null };
  /** The footer floats over a zoomed picture: the buttons take the scrim. */
  scrim?: boolean;
}>();
const sides = computed(() => [
  { side: 'a' as const, vote: props.vote, favorite: props.favorite },
  { side: 'b' as const, vote: props.againstVote, favorite: props.againstFavorite === true },
]);
/** Why a side's «У кошик» is refused now, or undefined. */
function holdWords(side: CompareSide): string | undefined {
  const hold = props.held?.[side];
  return hold === null || hold === undefined ? undefined : HOLD_WORDS[hold];
}

const emit = defineEmits<{
  like: [];
  dislike: [];
  favorite: [];
  /** A button of a comparison's group: what it asks for the frame on that side. */
  side: [side: CompareSide, act: SideAct];
}>();
</script>

<template>
  <div v-if="comparing" class="c-preview-stage-votes">
    <c-preview-votes
      v-for="one in sides"
      :key="one.side"
      :mark="one.side.toUpperCase()"
      :data-testid="`preview-votes-${one.side}`"
      :vote="one.vote"
      :scrim="scrim"
      @like="emit('side', one.side, 'like')"
      @dislike="emit('side', one.side, 'dislike')"
    >
      <c-icon-button
        icon="favorite"
        :label="favoriteLabel(one.favorite)"
        :pressed="one.favorite"
        :scrim="scrim"
        @click="emit('side', one.side, 'favorite')"
      />
      <c-icon-button
        :icon="trash().icon"
        :label="trash().label"
        :reason="holdWords(one.side)"
        :scrim="scrim"
        @click="emit('side', one.side, 'trash')"
      />
    </c-preview-votes>
  </div>
  <c-preview-votes
    v-else
    :vote="vote"
    :scrim="scrim"
    @like="emit('like')"
    @dislike="emit('dislike')"
  >
    <c-icon-button
      icon="favorite"
      :label="favoriteLabel(favorite)"
      :kbd="shortcutKeys('frame.favorite')"
      :pressed="favorite"
      :scrim="scrim"
      @click="emit('favorite')"
    />
  </c-preview-votes>
</template>

<style lang="sass" scoped>
// the two vote groups of a comparison, a wider gap between them than inside one
.c-preview-stage-votes
  display: flex
  align-items: center
  gap: space(3)
</style>
