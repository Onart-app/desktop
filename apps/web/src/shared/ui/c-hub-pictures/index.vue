<script setup lang="ts">
import { ref } from 'vue';

import { useHubPictures, useSettingsLayer } from '../../lib/index.ts';
import CHubStrip from '../c-hub-strip/index.vue';
import CImageViewer from '../c-image-viewer/index.vue';

/**
 * `<c-hub-pictures :images="detail.images" :title="title" />` — the pictures of a hub card: `c-hub-strip` (the
 * studio's 256 / 768 previews, never the pinned Hugging Face URL, the CSP allows only its own pictures), and a press on a tile opens
 * `c-image-viewer` teleported into the settings page's layer (`useHubPictures`: the rest of the window goes `inert`, Esc is the viewer's
 * first, closing puts the focus back on the tile, with its ring after a close by key). The viewer also goes with the card and when the
 * pictures change. The parent draws it only when the card has pictures and puts the hairline above it. Shared by the «LoRA» and «Асистент» cards.
 */
const props = defineProps<{
  /** `thumb` is the studio's `/hub/images/<key>` path; `prompt` the hover and the viewer's label; `before` the input of a before-and-after pair whose result is `thumb`: the viewer compares them. */
  images: readonly {
    thumb: string;
    prompt?: string | undefined;
    before?: { thumb: string } | undefined;
  }[];
  /** The viewer's title: the card's name. */
  title: string;
}>();

const root = ref<HTMLElement | null>(null);
const layer = useSettingsLayer();
const pictures = useHubPictures(() => props.images, root);
</script>

<template>
  <div ref="root" class="c-hub-pictures">
    <c-hub-strip :images="pictures.strip.value" @open="pictures.show" />
    <!-- the viewer stands in the settings page's layer, over the whole box; deferred, as the layer is drawn after the section -->
    <teleport :to="layer.el.value" defer :disabled="layer.el.value === null">
      <c-image-viewer
        v-if="pictures.showing.value"
        v-model:index="pictures.at.value"
        :images="pictures.viewer.value"
        :title="title"
        :phone="pictures.narrow.value"
        @close="(by) => void pictures.hide(true, by === 'key')"
      />
    </teleport>
  </div>
</template>
