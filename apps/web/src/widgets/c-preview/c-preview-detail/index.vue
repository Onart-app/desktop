<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { CIcon, CIconButton } from '../../../shared/ui/index.ts';
import CPreviewInfo from '../c-preview-info/index.vue';

import type { InfoNames } from '../../../entities/frame/index.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/** What the detail reports, as one object: the viewer holds it and its two forms hand it on with `v-on`. */
export interface DetailListeners {
  copy: (what: string, value: string) => void;
  open: (id: FrameId) => void;
  viewRefs: (ids: FrameId[], index: number) => void;
  retry: () => void;
  commentSave: (text: string) => void;
  commentRemove: () => void;
}

/**
 * `<c-preview-detail :frame :names :trash :failed @copy @open @view-refs @comment-save @comment-remove @retry />` — what the
 * side panel's scroll and the phone's info sheet hold: the info of the open frame (`c-preview-info`), or, when the
 * frame could not be loaded, «Кадр недоступний» with a retry. Nothing before the frame has loaded and has not failed.
 */
defineProps<{
  /** The open frame, once loaded. */
  frame: Frame | undefined;
  names: InfoNames;
  /** The frame is in the trash: no comment field. */
  trash: boolean;
  /** The frame could not be loaded. */
  failed: boolean;
}>();
const emit = defineEmits<{
  copy: [what: string, value: string];
  open: [id: FrameId];
  viewRefs: [ids: FrameId[], index: number];
  retry: [];
  commentSave: [text: string];
  commentRemove: [];
}>();
</script>

<template>
  <c-preview-info
    v-if="frame"
    :frame="frame"
    :names="names"
    :trash="trash"
    @copy="(what, value) => emit('copy', what, value)"
    @open="(id) => emit('open', id)"
    @view-refs="(ids, index) => emit('viewRefs', ids, index)"
    @comment-save="(text) => emit('commentSave', text)"
    @comment-remove="emit('commentRemove')"
  />
  <div v-else-if="failed" class="c-preview-detail__error" role="alert">
    <c-icon class="c-preview-detail__alert" name="alert" />
    <span class="c-preview-detail__missing">{{ t().unavailable }}</span>
    <c-icon-button icon="retry" :label="t().retry" @click="emit('retry')" />
  </div>
</template>

<style lang="sass" scoped>
.c-preview-detail__error
  display: flex
  align-items: center
  gap: space(2)

// the failure's icon in the danger tone beside the plain words; the retry stays at the end
.c-preview-detail__alert
  +alert-icon
  width: size(icon-sm)
  height: size(icon-sm)

.c-preview-detail__missing
  flex: 1
  +text(body, 2)
</style>
