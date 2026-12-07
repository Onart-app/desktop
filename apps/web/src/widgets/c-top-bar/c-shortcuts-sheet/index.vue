<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue';

import { useCloseOnSettings } from '../../../features/settings-nav/index.ts';
import { shortcutPressed } from '../../../shared/lib/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';
import { KEYS_ENTRY } from '../more-entries.ts';
import { isSheetChord, sheetKey } from '../sheet-keys.ts';
import { useBarAnchor } from '../use-bar-anchor.ts';
import CKeysWindow from './c-keys-window/index.vue';

/**
 * `<c-shortcuts-sheet />` — the keyboard icon of the top bar and the keys window it opens (`c-keys-window`, a modal on the shared
 * layer): the shortcuts of the studio from `shared/lib` `SHORTCUTS` in tabs by the place they apply. «?» opens it from
 * anywhere but a field, a menu or a dialog (`sheet-keys.ts`), and closes it again; Esc, a click on the backdrop or the button close it
 * too. Focus goes to the window on open and back to where it was before (the button when it was a click; the gallery's tile when that
 * place is gone). The phone has no keys: the parent does not draw this there. Label, icon and keycaps are `KEYS_ENTRY`, shared with the menu sheet's row. On the phone layout of a PC tab the parent hides the
 * icon and the phone's menu button carries the entry: it passes the button as `anchorEl` and owns `open` (`v-model:open`), and the focus goes back to it.
 */
const props = defineProps<{
  /** What the focus returns to instead of the sheet's own icon: the phone's menu button, while the icon is not in the bar. */
  anchorEl?: HTMLElement | null | undefined;
}>();
const open = defineModel<boolean>('open', { default: false });
const { button, anchor } = useBarAnchor(() => props.anchorEl);
/** What had focus when the window opened: the window gives focus back to it when it closes (`c-modal-box`). */
let opener: Element | null = null;

// opened by the phone's menu button (nobody set an opener): focus goes back to the anchor; a closed window forgets its opener
watch(open, (now) => {
  if (now) {
    opener ??= anchor.value;
  } else {
    opener = null;
  }
});

// the settings window is the one layer over the page: opening it closes the keys window
useCloseOnSettings(() => {
  open.value = false;
});

function close(): void {
  open.value = false;
}

function toggleByButton(): void {
  if (open.value) {
    close();
    return;
  }
  opener = anchor.value;
  open.value = true;
}

function onKeydown(event: KeyboardEvent): void {
  if (open.value) {
    // focus sits in the window's own dialog, which a plain «?» check would ignore: «?» again closes
    if (isSheetChord(event)) {
      event.preventDefault();
      shortcutPressed(event, 'sheet');
      close();
    }
    return;
  }
  if (sheetKey(event, event.target instanceof Element ? event.target : null)) {
    event.preventDefault();
    shortcutPressed(event, 'sheet');
    opener = document.activeElement;
    open.value = true;
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="c-shortcuts-sheet">
    <c-icon-button
      ref="button"
      :icon="KEYS_ENTRY.icon"
      :label="KEYS_ENTRY.label"
      :kbd="KEYS_ENTRY.kbd"
      :pressed="open"
      aria-haspopup="dialog"
      :aria-expanded="open"
      data-testid="shortcuts-trigger"
      @click="toggleByButton"
    />
    <c-keys-window v-if="open" :return-to="opener" @close="close" />
  </div>
</template>

<style lang="sass" scoped>
.c-shortcuts-sheet
  display: flex
  align-items: center
</style>
