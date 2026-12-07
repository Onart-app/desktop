<script setup lang="ts">
import { computed } from 'vue';

import { CProjectPick } from '../../../entities/project/index.ts';
import { w } from '../../../shared/i18n/index.ts';

import type { MovePick } from '../use-move-pick.ts';

/**
 * `<c-move-pick :pick />` — the project picker `useMovePick` opens for M and «Перемістити…»: `c-project-pick` over the workspace on
 * screen, the last row «Інше місце…» opening the dialog where frames go. The gallery and the viewer draw it beside their `c-place-dialog`.
 */
defineProps<{
  /** What `useMovePick` returned. */
  pick: MovePick;
}>();
const moreLabel = computed(() => w().web.features.frameActions.moveElsewhere);
</script>
<template>
  <c-project-pick
    :open="pick.open.value"
    :workspace-id="pick.workspaceId.value"
    :anchor="pick.anchor.value"
    :hide="pick.hide.value"
    :more-label="moreLabel"
    @update:open="pick.setOpen"
    @pick="(id) => void pick.pick(id)"
    @more="pick.more"
  />
</template>
