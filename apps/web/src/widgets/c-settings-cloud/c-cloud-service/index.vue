<script setup lang="ts">
import { REMOTE_PROVIDER_FACTS } from '@onart/contracts';
import { computed } from 'vue';

import { priceMeta } from '../../../entities/cloud/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CPageGroup, CPageRow, CSettingRow } from '../../../shared/ui/index.ts';
import CCloudKey from '../c-cloud-key/index.vue';
import CCloudMoreRow from '../c-cloud-more-row/index.vue';
import CCloudPage from '../c-cloud-page/index.vue';
import CCloudUseRow from '../c-cloud-use-row/index.vue';
import { useCloudProviders } from '../use-cloud-providers.ts';
import { useModelsShown } from '../use-models-shown.ts';

import type { RemoteServiceId } from '@onart/contracts';
import type { RemoteModelRow } from '../servers-view.ts';

/**
 * `<c-cloud-service id="fal" :models @back />` — a connected image service's page, in place of the groups (← «Назад» or a free Esc comes back): its key
 * (write-only: stored reads «задано»; a typed key is ONE `settings.set` with `keys`, which the service checks first: a refused one reads «Ключ не
 * підійшов»; «Де взяти ключ» opens its key page, its tooltip says how the service is paid and what its key looks like), the switch «У меню «Модель»» (on writes `cloud.active`, so «Модель» lists this service's models alone;
 * the service in use stands on, disabled: another service's switch moves it), its models with their price (the first eight; «Ще N» shows the rest in
 * place) and «Видалити підключення» at the head's end (forgets the key, which ends the connection, then back). Test ids: `service-key`,
 * `service-key-refused`, `service-key-link`, `service-in-menu`, `service-model-<i>`, `service-more`, `service-remove`.
 */
const props = defineProps<{
  id: RemoteServiceId;
  /** The models «Модель» can list: this service's are found by their provider. */
  models: readonly (RemoteModelRow & { readonly name: string })[];
}>();
const emit = defineEmits<{ back: [] }>();
const t = () => w().web.widgets.cSettingsCloud;

const cloud = useCloudProviders();
const provider = computed(() => cloud.provider(props.id));
const inMenu = computed(() => cloud.activeId.value === props.id);
const keyPage = computed(() => REMOTE_PROVIDER_FACTS[props.id].keyPage);

const own = computed(() => props.models.filter((model) => model.remote?.provider === props.id));
const { all, listed, more } = useModelsShown(() => own.value);

async function remove(): Promise<void> {
  if (await provider.value.forget()) {
    emit('back');
  }
}
</script>

<template>
  <c-cloud-page
    test-prefix="service"
    :title="w().common.remoteProviders[id]"
    :read-only="cloud.readOnly.value"
    @back="emit('back')"
    @remove="() => void remove()"
  >
    <c-page-row :cells="1">
      <c-setting-row v-if="cloud.readOnly.value" :title="t().apiKey" :value="t().keySet" />
      <c-cloud-key
        v-else
        :field="provider"
        :placeholder="t().keySet"
        :key-page="keyPage"
        :tip="t().providerTips[id]"
        test-id="service-key"
      />
    </c-page-row>
    <c-cloud-use-row
      :title="t().useInMenu"
      :note="t().useInMenuNote"
      :active="inMenu"
      :read-only="cloud.readOnly.value"
      test-id="service-in-menu"
      @use="() => void cloud.choose(id)"
    />
    <c-page-group v-if="own.length > 0" :title="t().models">
      <c-page-row v-for="(model, at) in listed" :key="model.name" :cells="1">
        <c-setting-row
          :title="model.name"
          :value="priceMeta(model.remote?.price)"
          :data-testid="`service-model-${at}`"
        />
      </c-page-row>
      <c-cloud-more-row
        v-if="more > 0"
        :more="more"
        data-testid="service-more"
        @show="all = true"
      />
    </c-page-group>
  </c-cloud-page>
</template>
