<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { ref } from 'vue';

import { CIcon, CTooltip } from '../../../shared/ui/index.ts';

/**
 * `<c-pc-only />` — the one place a settings section says «Лише з ПК»: a lock beside the section's title with that tooltip, on a device
 * that is not this PC. `text` is the right's reason where a right opens the section (the default is «Лише з ПК»). No section draws a line, a tag or a chip for it, so nothing in a section moves with the device. The page places it.
 */
const mark = ref<HTMLElement | null>(null);
defineProps<{ text?: string }>();
</script>

<template>
  <span
    ref="mark"
    class="c-pc-only"
    role="img"
    :aria-label="text ?? w().common.pcOnly"
    data-testid="settings-pc-only"
  >
    <c-icon name="lock" />
    <c-tooltip :target="mark" :text="text ?? w().common.pcOnly" />
  </span>
</template>

<style lang="sass" scoped>
.c-pc-only
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  width: size(icon-btn)
  height: size(icon-btn)
  +tone(3, icon)
</style>
