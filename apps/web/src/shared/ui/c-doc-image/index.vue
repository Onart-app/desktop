<script setup lang="ts">
import { computed, ref } from 'vue';

/**
 * `<c-doc-image :thumb :alt :block />` — a picture of a description (`c-doc`): the studio's own path to it at 768 px, loaded when it comes
 * near the view, never wider than the page. `block` is a picture of its own (up to the page's width); otherwise it stands in a line at the
 * height of its text (a badge). A picture the studio could not give a path to (`thumb` absent) or that fails to load is its alt text, with no frame.
 */
const props = defineProps<{
  thumb: string | undefined;
  alt: string;
  block?: boolean | undefined;
}>();

/** The studio's preview of a hub picture: the long side in px. */
const PREVIEW = 768;

const failed = ref(false);
const src = computed(() =>
  props.thumb === undefined ? undefined : `${props.thumb}?w=${String(PREVIEW)}`,
);
</script>

<template>
  <img
    v-if="src !== undefined && !failed"
    class="c-doc-image"
    :class="{ 'c-doc-image_block': block }"
    :src="src"
    :alt="alt"
    loading="lazy"
    decoding="async"
    @error="failed = true"
  />
  <span v-else-if="alt !== ''" class="c-doc-image__alt">{{ alt }}</span>
</template>

<style lang="sass" scoped>
// in a line: at the height of the text, so a row of badges reads as a row of words
.c-doc-image
  max-width: 100%
  height: lh(2)
  vertical-align: text-bottom

// of its own: its natural size, never wider than the page, the radius of a tile
.c-doc-image_block
  display: block
  height: auto
  border-radius: radius(sm)

.c-doc-image__alt
  +tone(2)
</style>
