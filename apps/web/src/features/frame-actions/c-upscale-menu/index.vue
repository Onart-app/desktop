<script setup lang="ts">
import { computed } from 'vue';

import { CMenu, showToast } from '../../../shared/ui/index.ts';
import { readLongSide, scaleOfRow, upscaleMenuEntries } from '../upscale-menu.ts';

import type { UpscaleSize } from '@onart/contracts';
import type { MenuAsk } from '../use-menu-ask.ts';
import type { FrameSize } from '../upscale-menu.ts';

/**
 * `<c-upscale-menu :ask :sizes @pick />` — the second menu of «Збільшити…» that `useMenuAsk` opens: «×2», «×4» (a row is drawn where some frame can
 * take it, and over one frame it says the long side it makes) and, after a divider, a field that types the long side to end at (Enter or
 * the ✓ runs it; a refusal says why in a toast and keeps the text; Esc drops the text, then closes). It hangs from where the ask says (the frame
 * menu's point, or the button it came from); on the phone it is a sheet. It only says the size (`pick`): the owner runs it.
 */
const props = defineProps<{
  /** What `useMenuAsk` returned. */
  ask: MenuAsk;
  /** The sizes of the frames asked; undefined where one is not known. */
  sizes: readonly (FrameSize | undefined)[];
}>();
const emit = defineEmits<{
  /** A size was chosen; the menu is closing. */
  pick: [size: UpscaleSize];
}>();

/** The typed side: runs it and closes the menu, or toasts why not (the field then keeps the text). */
function save(text: string): Promise<boolean> {
  const read = readLongSide(text, props.sizes);
  if ('refusal' in read) {
    showToast({ text: read.refusal });
    return Promise.resolve(false);
  }
  emit('pick', read.size);
  props.ask.setOpen(false);
  return Promise.resolve(true);
}

const entries = computed(() => upscaleMenuEntries(props.sizes, save));

function onAction(value: string): void {
  const size = scaleOfRow(value);
  if (size !== null) {
    emit('pick', size);
  }
}
</script>

<template>
  <c-menu
    v-if="ask.asked.value !== null"
    :open="ask.open.value"
    mode="action"
    :anchor="ask.asked.value.anchor"
    :by-touch="ask.asked.value.byTouch"
    :entries="entries"
    @update:open="ask.setOpen"
    @action="onAction"
  />
</template>
