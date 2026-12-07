<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed } from 'vue';

import { drawQr } from './qr-path.ts';

/**
 * `<c-qr text="http://192.168.1.20:9240" />` — the QR code of `text` as one inline SVG: the matrix from
 * `uqr`, drawn as a single path of 4 px modules with a 4-module quiet zone, in the dark token on the near-white token
 * with radius 8. Dark on light always: phone cameras refuse an inverted code. The root is the SVG itself, so the parent
 * places it with a class. `label` is its accessible name.
 */
const props = withDefaults(
  defineProps<{
    /** What the code says (an address). */
    text: string;
    /** The image's accessible name. */
    label?: string | undefined;
  }>(),
  { label: undefined },
);

const nameShown = computed(() => props.label ?? w().web.shared.ui.qrAddress);

const drawing = computed(() => drawQr(props.text));
</script>

<template>
  <svg
    class="c-qr"
    role="img"
    :aria-label="nameShown"
    :width="drawing.px"
    :height="drawing.px"
    :viewBox="`0 0 ${drawing.box} ${drawing.box}`"
    shape-rendering="crispEdges"
    :data-modules="drawing.modules"
  >
    <path class="c-qr__modules" :d="drawing.path" />
  </svg>
</template>

<style lang="sass" scoped>
.c-qr
  display: block
  flex: none
  background: accent()
  +squircle(sm)

.c-qr__modules
  fill: on-light()
</style>
