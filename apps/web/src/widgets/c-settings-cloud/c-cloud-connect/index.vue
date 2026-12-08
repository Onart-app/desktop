<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { CButton } from '../../../shared/ui/index.ts';

import type { ConnectForm } from '../use-cloud-connections.ts';

/**
 * `<c-cloud-connect :form data-testid="assistant-connect" />` — «Підключити» at a group's head: enabled once the connect row holds what the connection needs, busy while the server is asked.
 */
defineProps<{ form: Pick<ConnectForm, 'checking' | 'ready' | 'check'> }>();
</script>

<template>
  <c-button
    compact
    :busy="form.checking.value"
    :disabled="!form.ready.value || form.checking.value"
    @click="() => void form.check()"
    >{{ w().web.widgets.cSettingsCloud.connect }}</c-button
  >
</template>
