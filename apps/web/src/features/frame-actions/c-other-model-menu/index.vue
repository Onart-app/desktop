<script setup lang="ts">
import { computed } from 'vue';

import { CMenu } from '../../../shared/ui/index.ts';
import { otherModelEntries } from '../other-model-menu.ts';

import type { ModelId } from '@onart/contracts';
import type { OtherModelChoice } from '../other-model-menu.ts';
import type { MenuAsk } from '../use-menu-ask.ts';

/**
 * `<c-other-model-menu :ask :choices @pick />` — the second menu of «Той самий кадр на іншій моделі» that `useMenuAsk` opens: a row per
 * installed model but the frame's own, in the list's order; one that cannot take the frame's request stands disabled with its reason. It hangs
 * from where the ask says (the frame menu's point, or the button it came from); on the phone it is a sheet. It draws nothing until the
 * choices are in, and only says the model (`pick`): the owner asks.
 */
const props = defineProps<{
  /** What `useMenuAsk` returned. */
  ask: MenuAsk;
  /** The models to offer (`useOtherModelChoices`): empty while the frame's request is being read. */
  choices: readonly OtherModelChoice[];
}>();
const emit = defineEmits<{
  /** A model was chosen; the menu is closing. */
  pick: [model: ModelId];
}>();

const entries = computed(() => otherModelEntries(props.choices));

function onAction(value: string): void {
  const chosen = props.choices.find((one) => one.id === value);
  if (chosen !== undefined) {
    emit('pick', chosen.id);
  }
}
</script>

<template>
  <c-menu
    v-if="ask.asked.value !== null && choices.length > 0"
    :open="ask.open.value"
    mode="action"
    :anchor="ask.asked.value.anchor"
    :by-touch="ask.asked.value.byTouch"
    :entries="entries"
    @update:open="ask.setOpen"
    @action="onAction"
  />
</template>
