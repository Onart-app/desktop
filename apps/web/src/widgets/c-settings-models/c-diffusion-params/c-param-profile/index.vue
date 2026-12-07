<script setup lang="ts">
import { CPageRow, CRecommendedSlider } from '../../../../shared/ui/index.ts';

import type { ParamKey, ProfileRows } from '../../../../entities/diffusion/index.ts';

/**
 * `<c-param-profile :profile="profile" :drafts="drafts" @move />` — one built-in profile of the «Параметри» tab: its «Кроки» and «Розмір» sliders, two to a row (one below the other on a narrow section), the row of the
 * profile's `c-page-group` (the group draws the hairline and the name «Ескіз», «Стандарт», «Деталь»). A slider shows its
 * draft while it is moved, its notch and reset value are the recommended ones. Test ids: `diffusion-slider-<key>`.
 * `c-diffusion-params` places it and commits.
 */
defineProps<{
  profile: ProfileRows;
  /** The sliders’ drafts by key: what a slider shows while the user moves it. */
  drafts: Readonly<Record<string, number>>;
}>();
const emit = defineEmits<{ move: [key: ParamKey, value: number] }>();
</script>

<template>
  <c-page-row :pair="profile.longSide !== null">
    <c-recommended-slider
      v-for="one in profile.longSide === null ? [profile.steps] : [profile.steps, profile.longSide]"
      :key="one.key"
      :model-value="drafts[one.key] ?? one.value"
      :spec="one"
      :recommended="one.recommended"
      :data-testid="`diffusion-slider-${one.key}`"
      @update:model-value="(value) => emit('move', one.key, value)"
    />
  </c-page-row>
</template>
