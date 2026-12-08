<script setup lang="ts">
import comfyui from '../c-provider-logo/logos/comfyui.svg';
import llamacpp from './logos/llamacpp.png';

/**
 * `<c-engine-logo engine="comfy" />` — the mark of a local engine (ComfyUI, llama.cpp), the project's own file as it gives it, never recoloured, on a square of
 * the icon's size (`block`: the height of the engine block's two lines, 48 px). Decorative (`aria-hidden`): the row says the name. The parent places it.
 */
defineProps<{
  /** ComfyUI or llama.cpp. */
  engine: 'comfy' | 'llama';
  /** The size of the engine block's rows instead of the icon's. */
  block?: boolean;
}>();

const FILES: Readonly<Record<'comfy' | 'llama', string>> = { comfy: comfyui, llama: llamacpp };
</script>

<template>
  <span class="c-engine-logo" :class="{ 'c-engine-logo_block': block }" :data-engine="engine">
    <img
      class="c-engine-logo__image"
      :src="FILES[engine]"
      alt=""
      data-icon-free="an engine's own logo"
    />
  </span>
</template>

<style lang="sass" scoped>
.c-engine-logo
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  width: size(icon)
  height: size(icon)

.c-engine-logo_block
  width: size(engine-logo)
  height: size(engine-logo)

.c-engine-logo__image
  display: block
  width: 100%
  height: 100%
  object-fit: contain
  // llama.cpp's mark comes on its own dark ground: the corners follow a tile's
  +squircle(sm)
</style>
