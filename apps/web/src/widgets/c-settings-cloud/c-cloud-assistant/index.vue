<script setup lang="ts">
import { DEFAULT_LLM_BASE_URL, LlmBaseUrlSchema } from '@onart/contracts';
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CPageRow } from '../../../shared/ui/index.ts';
import CCloudAddress from '../c-cloud-address/index.vue';
import CCloudGroup from '../c-cloud-group/index.vue';
import CCloudKey from '../c-cloud-key/index.vue';
import CSpendLimit from '../c-spend-limit/index.vue';
import { assistantRows } from '../servers-view.ts';
import { useConnectForm, useServerConnect } from '../use-cloud-connections.ts';
import { useSpendLimit } from '../use-spend-limit.ts';

import type { Refusal } from '../../../entities/llm/index.ts';
import type { ServerCheck } from '../servers-view.ts';
import type { LlmSettings, LlmSettingsPatch } from '@onart/contracts';

/**
 * `<c-cloud-assistant :saved="llm" :checks :commit :read-only @open />` — the group «Сервери асистента» of the servers page, rows on the page (no block of
 * its own): the add row [«Адреса» | «Ключ API»] with «Підключити» at the head's end, enabled once the address has text (ONE `settings.set` with
 * `llm.connect`: the studio asks the server for its models with the key first and keeps it only when it answers, then its page opens; a refusal says why on
 * the key's line), then a `c-conn-row` per server (its host, its model and «N моделей», or only why it does not answer; the pin on the one the assistant
 * runs on, `llm.active`), then the assistant's monthly limit while the server in use prices its calls. Read-only: no add row, no act; rows as facts.
 * Test ids: `assistant-servers`, `assistant-address`, `assistant-key`, `assistant-key-refused`, `assistant-connect`, `conn-<id>`, `llm-limit`.
 */
const props = defineProps<{
  saved: LlmSettings;
  /** The last check of each server, by its id. */
  checks: (id: string) => ServerCheck;
  commit: (patch: LlmSettingsPatch, label?: string) => Promise<Refusal | null>;
  readOnly?: boolean | undefined;
}>();
const emit = defineEmits<{
  /** A server's row was pressed, or one was just connected: its page opens. */
  open: [id: string];
}>();
defineOptions({ pageItem: true });
const t = () => w().web.widgets.cSettingsCloud;

const form = useConnectForm(
  (id) => {
    emit('open', id);
  },
  useServerConnect(),
  { key: false, address: LlmBaseUrlSchema },
);
const rows = computed(() =>
  assistantRows(props.saved.servers ?? [], props.saved.active, props.checks),
);

// the limit of the assistant's calls, where the server in use reports what a call costs
const limit = useSpendLimit(
  () => ({ limit: props.saved.monthlyLimit, spent: props.saved.spent ?? 0 }),
  async (value) => {
    if ((await props.commit({ monthlyLimit: value })) !== null) {
      // the shared field says «Ліміт не збережено» and keeps the typed text
      throw new Error('The limit was not saved');
    }
  },
);
const priced = computed(() => {
  const active = props.saved.active;
  const check = active === undefined ? undefined : props.checks(active);
  return check?.kind === 'ok' && check.priced;
});
</script>

<template>
  <c-cloud-group
    :title="t().assistantServers"
    test-prefix="assistant"
    :rows="rows"
    :read-only="readOnly"
    :connect="form"
    @open="(id) => emit('open', id)"
  >
    <template #add>
      <c-page-row v-if="!readOnly" :cells="2">
        <c-cloud-address
          :form="form"
          :placeholder="DEFAULT_LLM_BASE_URL"
          data-testid="assistant-address"
        />
        <c-cloud-key :field="form.keyField" :placeholder="t().keyNone" test-id="assistant-key" />
      </c-page-row>
    </template>
    <template #foot>
      <c-page-row v-if="priced" :cells="1">
        <c-spend-limit :limit="limit" test-prefix="llm" :read-only="readOnly === true" />
      </c-page-row>
    </template>
  </c-cloud-group>
</template>
