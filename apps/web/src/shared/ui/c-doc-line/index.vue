<script setup lang="ts">
import type { DocInline } from '@onart/contracts';

import CDocImage from '../c-doc-image/index.vue';

/**
 * `<c-doc-line :line="block.children" />` — one line of a description (`c-doc`): text, strong, emphasis, inline code in the mono face, links that
 * open in the browser, pictures in the line (`c-doc-image`) and breaks. It draws no tag of the source: only these pieces. A link is
 * drawn only for an `https` address.
 */
defineOptions({ name: 'CDocLine' });
defineProps<{ line: readonly DocInline[] }>();

/** The address a link may carry: https only, so a source can never put a script or another scheme into the page. */
const safe = (href: string): string | undefined => (href.startsWith('https://') ? href : undefined);
</script>

<template>
  <template v-for="(piece, index) in line" :key="index">
    <template v-if="piece.t === 'text'">{{ piece.text }}</template>
    <code v-else-if="piece.t === 'code'" class="c-doc-line__code">{{ piece.text }}</code>
    <br v-else-if="piece.t === 'break'" />
    <c-doc-image v-else-if="piece.t === 'image'" :thumb="piece.thumb" :alt="piece.alt" />
    <strong v-else-if="piece.t === 'strong'" class="c-doc-line__strong"
      ><c-doc-line :line="piece.children"
    /></strong>
    <em v-else-if="piece.t === 'em'" class="c-doc-line__em"
      ><c-doc-line :line="piece.children"
    /></em>
    <a
      v-else-if="safe(piece.href) !== undefined"
      class="c-doc-line__link"
      :href="safe(piece.href)"
      target="_blank"
      rel="noopener noreferrer"
      ><c-doc-line :line="piece.children"
    /></a>
    <c-doc-line v-else :line="piece.children" />
  </template>
</template>

<style lang="sass" scoped>
.c-doc-line__strong
  font-weight: fw(semibold)
  +tone(1)

.c-doc-line__em
  font-style: italic

// inline code: the mono face at the text's size, in the secondary tone
.c-doc-line__code
  +code

.c-doc-line__link
  +tone(1)
  text-decoration: underline
  text-decoration-color: text-ink(3)
  text-underline-offset: space(.5)
  +can-hover
    &:hover
      text-decoration-color: text-ink(1)
  &:focus-visible
    +focus-ring
</style>
