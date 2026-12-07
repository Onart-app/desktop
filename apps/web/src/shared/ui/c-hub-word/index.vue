<script setup lang="ts">
import { ref } from 'vue';

import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-hub-word word="не вдалося" hint="Зʼєднання обірвалося" />` — the word of a hub catalog's row or file («у черзі», «42%»,
 * «не вдалося», «не підходить», «не перевірено»): the text in the tone the parent sets, and, when there is a `hint`,
 * one Ukrainian line as a `c-tooltip` (never a native `title`, never the studio's English). It takes no room of its own: the parent's
 * grid holds a fixed column for it, so a state change fills a slot that was already there. Attributes land on the span.
 */
defineProps<{
  /** The word; null draws an empty span (the slot stays). */
  word: string | null;
  /** The one-line reason on hover. */
  hint?: string | undefined;
  /** The row around it has a long press of its own (a card's menu): a finger's long press on the word shows no hint. */
  noLongPress?: boolean | undefined;
}>();

const span = ref<HTMLElement | null>(null);
</script>

<template>
  <span ref="span" class="c-hub-word"
    >{{ word }}<c-tooltip :target="span" :text="hint ?? ''" :no-long-press="noLongPress"
  /></span>
</template>

<style lang="sass" scoped>
.c-hub-word
  white-space: nowrap
</style>
