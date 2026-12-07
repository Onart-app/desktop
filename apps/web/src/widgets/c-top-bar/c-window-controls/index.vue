<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { onBeforeUnmount, ref } from 'vue';

import { windowShellBridge } from '../../../shared/lib/index.ts';
import { CDivider, CIconButton } from '../../../shared/ui/index.ts';

import type { WindowAction } from '../../../shared/lib/index.ts';

/**
 * `<c-window-controls />` — the frameless window's own buttons: a vertical hairline, then «Згорнути», «Розгорнути» / «Відновити»
 * (by whether the window is maximized: read once at mount, then pushed by the shell) and «Закрити вікно» (the registry's one ×), each a `c-icon-button` with a tooltip and no
 * shortcut. They exist only where the shell's bridge answers (`windowShellBridge()`: never in a browser), whatever the
 * layout, because a frameless window with no buttons could not be minimized or closed; the one exception is an agent
 * instance emulating a phone (`html[data-onart-phone]`, set by the agent API's `viewport phone`), which draws none. A press asks the shell and
 * waits for nothing: «Закрити вікно» hides the user's window to the tray, an app instance quits. The whole block is
 * `app-region: no-drag`, a hole in the bar's drag region.
 */
const bridge = windowShellBridge();
const maximized = ref(false);

if (bridge !== undefined) {
  // a shell that cannot answer leaves the window not maximized: only the icon is affected
  void bridge
    .getWindowState()
    .then((state) => {
      maximized.value = state.maximized === true;
    })
    .catch(() => undefined);
  const stop = bridge.onWindowState((state) => {
    maximized.value = state.maximized === true;
  });
  onBeforeUnmount(stop);
}

/** Asks the shell for `action`; its refusal or failure changes nothing on the page. */
function ask(action: WindowAction): void {
  void bridge?.windowAction(action).catch(() => undefined);
}
</script>

<template>
  <div v-if="bridge !== undefined" class="c-window-controls" data-testid="window-controls">
    <c-divider variant="vertical" class="c-window-controls__rule" />
    <c-icon-button icon="window-minimize" :label="w().common.collapse" @click="ask('minimize')" />
    <c-icon-button
      :icon="maximized ? 'window-restore' : 'window-maximize'"
      :label="maximized ? w().common.restore : w().common.expand"
      @click="ask('toggle-maximize')"
    />
    <c-icon-button icon="close" :label="w().common.closeWindow" @click="ask('close')" />
  </div>
</template>

<style lang="sass" scoped>
// the buttons keep the bar's 8 px gap; the block is a hole in the drag region (the hairline too: it is 1 px)
.c-window-controls
  display: flex
  align-items: center
  align-self: stretch
  gap: space(2)
  // reaches the bar's right edge (its 16 px padding): the whole bar-high block is no drag, so a throw to the corner
  // lands on «Закрити вікно»
  margin-right: -(space(4))
  padding-right: space(4)
  app-region: no-drag
  -webkit-app-region: no-drag

// an agent instance looked at as a phone (`rig viewport phone` sets the mark on <html>): a real phone has no window
// buttons, and these would widen the 390 px layout
:root[data-onart-phone] .c-window-controls
  display: none

// the hairline before the window buttons runs the bar's full height
.c-window-controls__rule
  align-self: stretch
  height: auto

// Fitts: each button's hit area is as high as the bar (an invisible 8 px above and below its 32 px), the last also
// reaches the screen's edge; the drawn button does not change
.c-window-controls :deep(.c-icon-button)
  position: relative
  &::before
    content: ''
    position: absolute
    top: -(space(2))
    right: 0
    bottom: -(space(2))
    left: 0

.c-window-controls :deep(.c-icon-button:last-child)::before
  right: -(space(4))
</style>
