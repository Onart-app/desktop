<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CCellSelect } from '../../../shared/ui/index.ts';
import { isLocalType, LOCAL_TYPE_ENTRIES } from '../local-type.ts';
import { useLocalTypeStore } from '../stores.ts';

/**
 * `<c-local-type-select />` — the type select at the start of every head of «Локальні моделі»: an inline filled select whose rows are each type's icon and name
 * (a separator before the additional models), the chosen one on the fill; the chip shows the chosen type's icon before its name. A pick sets the type the tab shows (`useLocalTypeStore`), so the catalog of that type takes
 * its place. Test id `local-type`.
 */
const store = useLocalTypeStore();
const label = computed(() => w().web.entities.localModels.typeLabel);

function pick(value: string | readonly string[] | null): void {
  if (typeof value === 'string' && isLocalType(value)) {
    store.pick(value);
  }
}
</script>

<template>
  <c-cell-select
    inline
    filled
    :label="label"
    :model-value="store.type"
    :entries="LOCAL_TYPE_ENTRIES"
    align="start"
    data-testid="local-type"
    @update:model-value="pick"
  />
</template>
