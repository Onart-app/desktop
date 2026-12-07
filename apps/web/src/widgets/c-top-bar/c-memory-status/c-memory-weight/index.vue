<script setup lang="ts">
import { ref } from 'vue';

import { CIcon, CTooltip } from '../../../../shared/ui/index.ts';

import type { IconName } from '../../../../shared/ui/index.ts';

/**
 * `<c-memory-weight :text :tip :icon />` — one weight of a part on a memory row («11GB»): the number with its own tooltip (a part held in two
 * places: what sits where, «У VRAM — 11GB»). `icon` is where it sits (the card for VRAM, the memory module for RAM), drawn right before the number;
 * the icon takes no height from the 16 px line (its 20 px box overhangs by 2 px each way). It owns its element, so a tooltip never lands on
 * the other weight; two pairs stand apart by the line's gap, no hairline; the parent places it through a class on the same node.
 */
defineProps<{ text: string; tip: string; icon?: IconName | undefined }>();
const el = ref<HTMLElement | null>(null);
</script>

<template>
  <span ref="el" class="c-memory-weight" data-testid="part-split">
    <c-icon v-if="icon !== undefined" class="c-memory-weight__icon" :name="icon" />
    {{ text }}
    <c-tooltip :target="el" :text="tip" />
  </span>
</template>

<style lang="sass" scoped>
// the icon and the number are one unit on the line's baseline-free centre; the icon's 20 px box overhangs the 16 px line equally, so the line keeps its height
.c-memory-weight
  display: inline-flex
  align-items: center
  gap: space(1)

.c-memory-weight__icon
  --weight-overhang: calc((#{lh(1)} - #{size(icon)}) / 2)
  margin: var(--weight-overhang) 0
  +tone(2, icon)
</style>
