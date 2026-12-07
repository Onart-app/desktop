<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { ownStrength, useComposer, useDraftStore } from '../../../features/compose/index.ts';
import { CSlider } from '../../../shared/ui/index.ts';

/**
 * «Сила зміни» under the references zone: how far an image-to-image frame moves from its start image, 0 (the picture as it is) to 1 (a new one).
 * Drawn only while the picked mode starts from a picture and takes a strength (`ownStrength`); its notch and its reset are the mode's own
 * number, and the request carries the value only when it departs from it (`strengthOf`). The value belongs to the draft (`draft.strength`,
 * null: the mode's own).
 */
const composer = useComposer();
const draft = useDraftStore();

const own = computed(() => ownStrength(composer.mode.value));
const value = computed({
  get: () => draft.strength ?? own.value ?? 0,
  set: (next: number) => {
    draft.strength = next;
  },
});
</script>

<template>
  <c-slider
    v-if="own !== undefined"
    v-model="value"
    class="c-strength-cell"
    :label="w().common.startWords.strength"
    :min="0"
    :max="1"
    :step="0.05"
    :default-value="own"
    :notch="own"
  />
</template>
