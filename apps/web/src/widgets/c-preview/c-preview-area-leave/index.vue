<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';

import type { AreaMode } from '../use-area-mode.ts';

/**
 * `<c-preview-area-leave :area />` — the two ways out of the viewer's area mode, a group of its own: ✓ «Застосувати», the primary, which hands
 * the painted area on (refused while nothing is painted), and ✗ «Скасувати», which leaves the mode without applying it. It stands right after
 * the tools in the floating bar on the PC and beside the tip's size in the phone's bottom row (`c-preview-area-foot`). The row's one height is
 * the parent's (`--row-h`); the placement is the parent's too.
 */
const props = defineProps<{ area: AreaMode }>();
const { ready, busy } = props.area;
</script>

<template>
  <div class="c-preview-area-leave" data-testid="area-leave">
    <c-icon-button
      icon="check"
      :label="w().common.apply"
      primary
      :busy="busy"
      :kbd="shortcutKeys('mask.done')"
      :reason="ready ? undefined : w().common.nothingPainted"
      data-testid="area-done"
      @click="area.done"
    />
    <c-icon-button
      icon="close"
      :label="w().common.cancel"
      :kbd="shortcutKeys('mask.leave')"
      data-testid="area-cancel"
      @click="area.cancel"
    />
  </div>
</template>

<style lang="sass" scoped>
.c-preview-area-leave
  display: flex
  flex: none
  align-items: center
  gap: space(1)
</style>
