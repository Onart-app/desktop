<script setup lang="ts">
import { ref } from 'vue';

import { useCloseOnSettings } from '../../../features/settings-nav/index.ts';
import { CIcon, CTooltip, pressedIcon } from '../../../shared/ui/index.ts';

import type { IconName } from '../../../shared/ui/index.ts';
import type { Keycaps } from '../../../shared/lib/index.ts';

/**
 * `<c-bar-list-status v-model:open icon="history" label="Історія дій" :filled testid="history">` — a top-bar icon that opens a list (the
 * action history, the notifications): the icon alone in a 32 px square, no number. The icon is dimmed while the list is empty
 * (`filled` false) and at rest once it holds rows; the box lights and the icon is drawn filled (`pressedIcon`) while the popover is open.
 * The tooltip is the label with `kbd`. Opening the settings window closes the popover. The default slot lies inside the button (a dot
 * at its top right, which the button positions); the `popover` slot gets the box to hang from. The parent places it.
 */
defineProps<{
  icon: IconName;
  /** The list's name: the accessible name and the tooltip. */
  label: string;
  /** The key that opens and closes the list, as keycaps. */
  kbd?: Keycaps | undefined;
  /** The list holds rows. */
  filled: boolean;
  /** The box's test id; the button's is `<testid>-trigger`. */
  testid: string;
}>();
const open = defineModel<boolean>('open', { default: false });

const trigger = ref<HTMLElement | null>(null);
const box = ref<HTMLElement | null>(null);

// the settings window is the one layer over the page: opening it closes the popover
useCloseOnSettings(() => {
  open.value = false;
});

defineSlots<{
  default?: () => unknown;
  popover: (props: { anchor: HTMLElement | null }) => unknown;
}>();
</script>

<template>
  <div ref="box" class="c-bar-list-status" :data-testid="testid">
    <button
      ref="trigger"
      class="c-bar-list-status__trigger"
      :class="{ 'c-bar-list-status__trigger_filled': filled }"
      type="button"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="label"
      :data-testid="`${testid}-trigger`"
      @click="open = !open"
    >
      <c-icon class="c-bar-list-status__icon" :name="open ? pressedIcon(icon) : icon" />
      <slot />
      <c-tooltip :target="trigger" :text="label" :kbd="kbd" />
    </button>
    <slot name="popover" :anchor="box" />
  </div>
</template>

<style lang="sass" scoped>
// the pill: one box, the 32 px square of the bar's other icon controls; hover tints it, and it stays lit while the popover is open
.c-bar-list-status
  display: flex
  align-items: center
  +top-bar-pill

.c-bar-list-status__trigger
  +top-bar-pill(trigger, both)
  position: relative
  // the icon alone: a 32 px square (on the phone a layer around it takes the finger)
  justify-content: center
  width: size(control-sm)
  padding: 0

// dimmed while the list is empty, at rest once it holds rows
.c-bar-list-status__icon
  +tone(3, icon)

.c-bar-list-status__trigger_filled .c-bar-list-status__icon
  +tone(2, icon)
</style>
