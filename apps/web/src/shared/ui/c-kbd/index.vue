<script setup lang="ts">
import { computed } from 'vue';

import { parseKeys } from './parse-keys.ts';
import type { Keycaps } from '../../lib/index.ts';

/**
 * `<c-kbd keys="Ctrl+Shift+S" />` — a shortcut hint with one look everywhere (menus, tooltips,
 * buttons): every key is its own keycap (a one-character key a square) and a combo is joined by a thin «+». `light` is for a
 * hint on the white primary button (dark ink on a light fill).
 */
const props = withDefaults(
  defineProps<{
    /** The shortcut: `Ctrl+Z`, `Alt+↑ / ↓`, `Пробіл`. */
    keys: Keycaps;
    /** Dark ink instead of white, for the primary button. */
    light?: boolean;
  }>(),
  { light: false },
);

const tokens = computed(() => parseKeys(props.keys));
</script>

<template>
  <span class="c-kbd" :class="{ 'c-kbd_light': light }">
    <template v-for="(token, i) in tokens" :key="i">
      <kbd
        v-if="token.kind === 'key'"
        class="c-kbd__key"
        :class="{ 'c-kbd__key_single': [...token.text].length === 1 }"
        >{{ token.text }}</kbd
      >
      <span v-else-if="token.kind === 'word'" class="c-kbd__word">{{ token.text }}</span>
      <span v-else-if="token.kind === 'plus'" class="c-kbd__plus">+</span>
      <span v-else class="c-kbd__plus">/</span>
    </template>
  </span>
</template>

<style lang="sass" scoped>
.c-kbd
  display: inline-flex
  align-items: center
  white-space: nowrap
  vertical-align: middle

// every key is its own keycap: a light fill, radius 4, 18 px high, no border
.c-kbd__key
  +keycap

// a one-character key is an 18 x 18 square with the glyph centred
.c-kbd__key_single
  width: exception(keycap)
  padding: 0

// the thin «+» of a combo and the «/» between alternatives: the keycaps' own weight and line height (an inherited 20 px
// line made the row taller than the 18 px cap wherever a Kbd stood in a button), so every Kbd measures the same
.c-kbd__plus
  margin: 0 space(.5)
  +text(small-value, 3)

.c-kbd__word
  +text(small-value, 3)

// on the white primary button: dark ink, the dark layer as the fill
.c-kbd_light .c-kbd__key
  +keycap(true)

.c-kbd_light .c-kbd__plus,
.c-kbd_light .c-kbd__word
  color: on-light()
</style>
