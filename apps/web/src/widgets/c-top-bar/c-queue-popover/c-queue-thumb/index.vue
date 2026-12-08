<script setup lang="ts">
import { frameFileUrl } from '../../../../shared/lib/index.ts';

import type { FrameId } from '@onart/contracts';

/**
 * `<c-queue-thumb :frame />` — the source frame's thumbnail of a post-processing row in the queue popover (`Job.sourceFrameId`):
 * a 20 px rounded picture (the 256 preview) hanging in the row's left padding where ✦ hangs on an LLM row; nothing is drawn
 * for `null` (every other row). The picture has no place of its own: the row hangs it with a class on the same node (`+hung`).
 */
defineProps<{
  /** The frame the job works on, or null. */
  frame: FrameId | null;
}>();
</script>

<template>
  <img
    v-if="frame !== null"
    class="c-queue-thumb"
    :src="frameFileUrl(frame, { w: 256 })"
    alt=""
    data-testid="queue-row-thumb"
    data-icon-free="the frame's own picture"
  />
</template>

<style lang="sass" scoped>
// the picture only: the parent places it (`+hung`)
.c-queue-thumb
  width: size(thumb)
  height: size(thumb)
  object-fit: cover
  +squircle(xs)
</style>
