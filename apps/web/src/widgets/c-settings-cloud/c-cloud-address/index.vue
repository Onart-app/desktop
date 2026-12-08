<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CField } from '../../../shared/ui/index.ts';

import type { ConnectForm } from '../use-cloud-connections.ts';

/**
 * `<c-cloud-address :form :placeholder data-testid="assistant-address" />` — the «Адреса» cell of a connect row: the address typed for a new connection; a typed edit takes the form's refusal away, Enter asks
 * the server. The attributes (the test id) go through to the cell.
 */
const props = defineProps<{
  form: Pick<ConnectForm, 'address' | 'edit' | 'check'>;
  /** An address as it is written. */
  placeholder: string;
}>();
const typed = computed(() => props.form.address);
</script>

<template>
  <c-field
    v-model="typed.value"
    cell
    :label="w().web.widgets.cSettingsCloud.address"
    :placeholder="placeholder"
    @input="form.edit()"
    @keydown.enter="() => void form.check()"
  />
</template>
