<script setup lang="ts">
import { CConnRow, CPageGroup, CPageRow } from '../../../shared/ui/index.ts';
import CCloudConnect from '../c-cloud-connect/index.vue';

import type { ConnView } from '../servers-view.ts';
import type { ConnectForm } from '../use-cloud-connections.ts';

/**
 * `<c-cloud-group title="Сервери асистента" test-prefix="assistant" :rows :read-only :connect="form" @open><template #add>…</template><template #foot>…</template></c-cloud-group>` — a group of the servers page: its
 * head with «Підключити» at the end (the `connect` form's, none on another device or while it is `undefined`; test ids `<test-prefix>-servers` and `<test-prefix>-connect`), the `add` rows that make a connection,
 * a `c-conn-row` per connection of `rows` (its logo, name over its facts, the state mark; a press sends `open` with its id, and on another device it reads as a fact; test id `conn-<id>`), then the `foot` rows.
 */
defineProps<{
  title: string;
  testPrefix: string;
  rows: readonly ConnView[];
  readOnly?: boolean | undefined;
  connect?: ConnectForm | undefined;
}>();
defineEmits<{ open: [id: string] }>();
defineSlots<{ add?: () => unknown; foot?: () => unknown }>();
defineOptions({ pageItem: true });
</script>

<template>
  <c-page-group :title="title" :data-testid="`${testPrefix}-servers`">
    <template v-if="!readOnly && connect !== undefined" #actions>
      <c-cloud-connect :form="connect" :data-testid="`${testPrefix}-connect`" />
    </template>
    <slot name="add" />
    <c-page-row v-for="one in rows" :key="one.id" :cells="1">
      <c-conn-row
        :name="one.name"
        :mark="one.mark"
        :facts="one.facts"
        :state="one.state"
        :state-tip="one.stateTip"
        :read-only="readOnly"
        :test-id="one.id"
        @open="$emit('open', one.id)"
      />
    </c-page-row>
    <slot name="foot" />
  </c-page-group>
</template>
