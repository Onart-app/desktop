<script setup lang="ts">
import {
  ConnectionAddressSchema,
  isRemoteServiceId,
  REMOTE_PROTOCOL_IDS,
  REMOTE_PROVIDER_FACTS,
  REMOTE_PROVIDER_IDS,
  REMOTE_SERVICE_IDS,
} from '@onart/contracts';
import { computed, ref, watch } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CCellSelect, CPageRow, CSettingRow, CSwitch } from '../../../shared/ui/index.ts';
import CCloudAddress from '../c-cloud-address/index.vue';
import CCloudGroup from '../c-cloud-group/index.vue';
import CCloudKey from '../c-cloud-key/index.vue';
import CSpendLimit from '../c-spend-limit/index.vue';
import { connectionTypeChoices } from '../connection-types.ts';
import { imageRows } from '../servers-view.ts';
import { useConnectForm, useImageConnect } from '../use-cloud-connections.ts';
import { useCloudProviders } from '../use-cloud-providers.ts';

import type { RemoteProviderId, RemoteProtocolId } from '@onart/contracts';
import type { MenuEntry } from '../../../shared/ui/index.ts';
import type { RemoteModelRow } from '../servers-view.ts';

/**
 * `<c-cloud-diffusion :models @open />` — the group «Сервери зображень» of the servers page, rows on the page (no block of its own): the add row — [«Новий сервіс» |
 * «Ключ API»], with «Адреса» between them when the protocol is chosen — then a `c-conn-row` per connection (the services whose key is stored and the
 * protocol's hosts alike: logo, name over «N моделей» and the price, the pin on the type whose models «Модель» lists, a press opens its page), then the
 * images' monthly limit beside «Витрати агентів» while any connection stands. «Новий сервіс» is the studio's select cell: the whole cell opens the menu of the
 * types (`connectionTypeChoices`: the services with their logos, a separator, the protocol; a connected one says «Підключено» and its pick opens its page).
 * A service's key is write-only: sent on leaving the field or Enter as ONE `settings.set` (the service checks it first; a refused one reads «Ключ не
 * підійшов»; «Де взяти ключ» links to its key page); a protocol's address and key go with «Підключити» at the group's head (ONE `settings.set` with
 * `cloud.connect`: kept only when the service answers, then its page opens; a refusal says why on the key's line). Read-only (`useSettingsReadOnly`): no
 * add row, no act; rows and money as facts. Test ids: `image-servers`, `image-type`, `image-address`, `image-key`, `image-key-refused`, `image-key-link`,
 * `image-connect`, `conn-<id>`, `cloud-limit`, `cloud-agents-spend`.
 */
const t = () => w().web.widgets.cSettingsCloud;
defineOptions({ pageItem: true });
const props = defineProps<{
  /** The models «Модель» can list: a service's row counts and prices its own. */
  models: readonly RemoteModelRow[];
}>();
const emit = defineEmits<{
  /** A connection's row was pressed, a connected type picked, or a connection just made: its page opens. */
  open: [id: string];
}>();
const { cloud, provider, isConnected, agentsMaySpend, setAgentsMaySpend, limit, readOnly } =
  useCloudProviders();

/** The type picked in the add row; until one is, the row stands on the first service not connected yet. */
const chosenType = ref<RemoteProviderId | null>(null);
const picked = computed<RemoteProviderId | null>(
  () => chosenType.value ?? REMOTE_SERVICE_IDS.find((id) => !isConnected(id)) ?? null,
);
const menuOpen = ref(false);
/** The protocol the add row is on, or none while it is on a service. */
const protocol = computed<RemoteProtocolId | undefined>(() =>
  REMOTE_PROTOCOL_IDS.find((one) => one === picked.value),
);
const form = useConnectForm(
  (id) => {
    emit('open', id);
  },
  useImageConnect(() => protocol.value),
  { key: true, address: ConnectionAddressSchema },
);
/** The key field of the service picked, or none. */
const service = computed(() => {
  const id = picked.value;
  return id === null || !isRemoteServiceId(id) ? undefined : provider(id);
});
const rows = computed(() => imageRows(cloud.value, props.models));
const nameOf = (id: RemoteProviderId): string => w().common.remoteProviders[id];

/** The menu's rows: the table's types, a connected one saying so at the row's end. */
const choices = computed<MenuEntry[]>(() =>
  connectionTypeChoices(nameOf, (id) =>
    isConnected(id) && protocol.value !== id && REMOTE_PROVIDER_FACTS[id].group === 'service'
      ? t().connected
      : t().providerMetas[id],
  ).map((row) =>
    row === 'sep'
      ? row
      : { value: row.value, label: row.label, provider: row.mark, meta: row.meta },
  ),
);

/** A pick: a connected service opens its page; another type takes the row (what was typed for the one left is taken back). */
function onPick(value: string | readonly string[] | null): void {
  const id = REMOTE_PROVIDER_IDS.find((one) => one === value);
  if (id === undefined) {
    return;
  }
  service.value?.reset();
  form.edit();
  if (REMOTE_PROVIDER_FACTS[id].group === 'service' && isConnected(id)) {
    chosenType.value = null;
    emit('open', id);
    return;
  }
  chosenType.value = id;
}

// a service whose key was stored is connected: its row joins the list and the add row goes on to the next service not connected
watch(
  () => service.value !== undefined && isConnected(service.value.id),
  (connected) => {
    if (connected) {
      chosenType.value = null;
    }
  },
);

const keyLink = computed(() =>
  picked.value === null ? undefined : REMOTE_PROVIDER_FACTS[picked.value].keyPage,
);
</script>

<template>
  <c-cloud-group
    :title="t().imageServers"
    test-prefix="image"
    :rows="rows"
    :read-only="readOnly"
    :connect="protocol === undefined ? undefined : form"
    @open="(id) => emit('open', id)"
  >
    <template #add>
      <c-page-row v-if="!readOnly" :cells="protocol === undefined ? 2 : 3">
        <c-cell-select
          v-model:open="menuOpen"
          :label="t().newService"
          :entries="choices"
          :model-value="picked"
          :min-width="280"
          data-testid="image-type"
          @update:model-value="onPick"
        />
        <c-cloud-address
          v-if="protocol !== undefined"
          :form="form"
          :placeholder="t().addressExample"
          data-testid="image-address"
        />
        <c-cloud-key
          :key="picked ?? ''"
          :field="protocol === undefined ? service : form.keyField"
          :placeholder="t().keyNone"
          :key-page="protocol === undefined ? keyLink : undefined"
          :tip="service === undefined ? undefined : t().providerTips[service.id]"
          test-id="image-key"
        />
      </c-page-row>
    </template>
    <template #foot>
      <c-page-row v-if="rows.length > 0" :cells="2">
        <c-spend-limit :limit="limit" test-prefix="cloud" :read-only="readOnly" />
        <c-setting-row
          :title="t().agentsSpend"
          :description="readOnly ? undefined : t().agentsSpendNote"
          :value="readOnly ? w().common.onOffWord(agentsMaySpend) : undefined"
          data-testid="cloud-agents-spend"
        >
          <c-switch
            :model-value="agentsMaySpend"
            :label="t().agentsSpend"
            data-testid="cloud-agents-spend-switch"
            @update:model-value="(next) => void setAgentsMaySpend(next)"
          />
        </c-setting-row>
      </c-page-row>
    </template>
  </c-cloud-group>
</template>
