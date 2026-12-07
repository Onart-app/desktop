<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { canCopyText } from '../../../shared/lib/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';
import CEnvironmentAction from '../c-environment-action/index.vue';

import type { EnvironmentView } from '../../../entities/environment/index.ts';

/**
 * `<c-engine-end :view="view" engine="llama" :busy="starting" @press @stop @copy />` — what stands at the end of an engine's row in the
 * engine block, the same for both engines: the 32 px icon «Копіювати звіт» after a failure, then the small button (`c-environment-action`:
 * the white «Оновити рушій» / «Завантажити рушій» / «Повторити», or «Зупинити» while it runs). The parent places it.
 */
defineProps<{
  view: EnvironmentView;
  engine: 'comfy' | 'llama';
  /** A start is on its way: the button waits. */
  busy: boolean;
}>();
const emit = defineEmits<{ press: []; stop: []; copy: [] }>();
// a page with no clipboard cannot copy the report: no button
const canCopy = canCopyText();
</script>

<template>
  <c-icon-button
    v-if="view.copy && canCopy"
    icon="copy"
    :label="w().web.shared.lib.engineWords.copyReport"
    :data-testid="engine === 'llama' ? 'llama-copy' : 'env-copy'"
    @click="emit('copy')"
  />
  <c-environment-action
    :view="view"
    :busy="busy"
    :engine="engine"
    @press="emit('press')"
    @stop="emit('stop')"
  />
</template>
