<script setup lang="ts">
import { computed } from 'vue';

import CProviderLogo from '../c-provider-logo/index.vue';

import type { Provider } from '@onart/contracts';

/**
 * `<c-provider-stack :providers="['huggingface', 'civitai']" />` — the sources «Усі» includes, as a stack of their logos: true circles
 * (`+stack-circle`, the references' look: never the squircle, ringed in the colour of the surface under the stack, `--stack-ring`) of 18 px
 * overlapping by 6, the first on top. Each holds one logo as the cards draw it (`c-provider-logo`, never recoloured). Decorative: the control
 * around it carries the name. The parent places it and says the ring when the surface is not the panel.
 */
const props = defineProps<{ providers: readonly Provider[] }>();

/** The providers with the layer each lies on: the first on top. */
const layers = computed(() =>
  props.providers.map((provider, at) => ({ provider, layer: props.providers.length - at })),
);
</script>

<template>
  <span class="c-provider-stack" aria-hidden="true" data-testid="provider-stack">
    <span
      v-for="{ provider, layer } in layers"
      :key="provider"
      class="c-provider-stack__circle"
      :style="{ '--c-provider-stack-z': layer }"
    >
      <c-provider-logo class="c-provider-stack__logo" :provider="provider" :tip="false" />
    </span>
  </span>
</template>

<style lang="sass" scoped>
// the circles lie side by side overlapping by `provider-overlap`; the stacking runs against the order (the first on top); its own context
// keeps the circles' z-indexes inside the stack
.c-provider-stack
  display: inline-flex
  flex: none
  align-items: center
  isolation: isolate

.c-provider-stack__circle
  display: grid
  flex: none
  place-items: center
  width: size(provider-circle)
  height: size(provider-circle)
  overflow: hidden
  background: var(--control)
  z-index: var(--c-provider-stack-z)
  +stack-circle(ring)
  &:not(:first-child)
    margin-left: -(size(provider-overlap))

// the logo fills its circle (its box is the icon's, 20 px, by default)
.c-provider-stack__circle :deep(.c-provider-logo)
  width: 100%
  height: 100%

// the studio's own glyph (the hand of «Свій файл») is drawn for a square: smaller, so the circle cuts none of it (a provider's logo fills the circle)
.c-provider-stack__circle :deep(.c-provider-logo__hand)
  width: size(provider-glyph)
  height: size(provider-glyph)
</style>
