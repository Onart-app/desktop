<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { CIconButton, CServerPage } from '../../../shared/ui/index.ts';

/**
 * `<c-cloud-page test-prefix="server" :title :read-only @back @remove><c-page-row …/></c-cloud-page>` — a connected server's or service's page in place of the groups (← «Назад» or a free Esc comes back):
 * a `c-server-page` with «Видалити підключення» at the head's end (`<test-prefix>-remove`; none on another device, which only reads). The owner removes and goes back.
 */
defineProps<{
  testPrefix: string;
  title: string;
  readOnly?: boolean | undefined;
}>();
const emit = defineEmits<{ back: []; remove: [] }>();
</script>

<template>
  <c-server-page :test-prefix="testPrefix" :title="title" @back="emit('back')">
    <template v-if="!readOnly" #actions>
      <c-icon-button
        icon="trash"
        :label="w().web.widgets.cSettingsCloud.removeConnection"
        :data-testid="`${testPrefix}-remove`"
        @click="emit('remove')"
      />
    </template>
    <slot />
  </c-server-page>
</template>
