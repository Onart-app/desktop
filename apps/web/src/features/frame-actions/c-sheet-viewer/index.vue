<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import { CImageViewer, CModalBox } from '../../../shared/ui/index.ts';
import { useSheetView } from '../use-sheet-view.ts';

/**
 * `<c-sheet-viewer />` — the contact sheet in the light viewer (`c-image-viewer`: «Назад», the zoom, a pinch on the phone), over the
 * whole area under the top bar, while `useSheetView` holds a sheet. The gallery draws it once; a press on «Назад», Esc or the
 * backdrop closes it.
 */
const title = computed(() => w().web.features.frameActions.rows.contactSheet);
const view = useSheetView();
const narrow = useMediaQuery(PHONE_QUERY);
const at = ref(0);
onBeforeUnmount(() => {
  view.hide();
});
const images = computed(() =>
  view.picture === null ? [] : [{ src: view.picture, label: title.value }],
);
</script>

<template>
  <c-modal-box v-if="view.picture !== null" :label="title" size="full" @close="view.hide()">
    <c-image-viewer
      v-model:index="at"
      :images="images"
      :title="title"
      :phone="narrow"
      @close="view.hide()"
    />
  </c-modal-box>
</template>
