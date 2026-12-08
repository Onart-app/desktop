<script setup lang="ts">
import { isRemoteServiceId, LlmServerIdSchema } from '@onart/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';

import { useHelper, useLlmServerChecks, useServerCheck } from '../../entities/llm/index.ts';
import { useSettingsReadOnly, useSourceKeysPage } from '../../entities/settings/index.ts';
import { useSectionEscape } from '../../features/settings-nav/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { isFreeEscape } from '../../shared/lib/index.ts';
import { CPage, CSettingsGate } from '../../shared/ui/index.ts';
import CCloudAssistant from './c-cloud-assistant/index.vue';
import CCloudConnection from './c-cloud-connection/index.vue';
import CCloudDiffusion from './c-cloud-diffusion/index.vue';
import CCloudServer from './c-cloud-server/index.vue';
import CCloudService from './c-cloud-service/index.vue';
import { serverCheckOf } from './servers-view.ts';

import type { ServerCheck } from './servers-view.ts';

/**
 * The «Хмарні моделі» section of the settings modal, the servers page: one `c-page` of rows with two groups by what their servers do, no raised block —
 * «Сервери асистента» (`c-cloud-assistant`: the add row [Адреса | Ключ API] with «Підключити», a row per server, the pin on the one the assistant runs
 * on, the assistant's limit while that server prices its calls) and «Сервери зображень» (`c-cloud-diffusion`: the add row [Новий сервіс | Ключ API], a
 * row per connection, the pin on the type whose models «Модель» lists, the images' limit with the agents' spending switch), then «Ключі джерел» (the
 * `keys` slot: the page assembles it from `c-settings-sources`, a widget never imports a sibling). Every row is one `c-conn-row`, and its press opens its
 * page in place of the groups (← «Назад» or a free Esc comes back): an assistant server's (`c-cloud-server`), a service's (`c-cloud-service`), a protocol
 * host's (`c-cloud-connection`). Each server's check (`settings.testLlm` of it) runs while the section shows. Every change is one `settings.set`; the
 * view follows `settings.changed`. Another device without the right reads the same rows as facts and changes nothing (`useSettingsReadOnly`). The
 * keys page (the `keys-page` slot, through the store `useSourceKeysPage`) opens from the gear and comes back the same way. Test ids: `settings-cloud`
 * (the root, with `data-connection` and `data-page`).
 */
defineSlots<{ keys?: () => unknown; 'keys-page'?: (props: { back: () => void }) => unknown }>();
const { settings, saved, commit } = useHelper();
const { orpc } = useStudioApi();
const models = useQuery(orpc.models.list.queryOptions());
const keysPage = useSourceKeysPage();
const { line } = useServerCheck({ saved, commit });
const readOnly = useSettingsReadOnly();

const serverIds = computed(() => (saved.value?.servers ?? []).map((one) => one.id));
const checks = useLlmServerChecks(serverIds);
/** A server's last check, by its id. */
const checkOf = (id: string): ServerCheck => {
  const query = checks.value[serverIds.value.indexOf(id)];
  return serverCheckOf(query?.data, query?.isError === true);
};
const remoteModels = computed(() => models.data.value ?? []);

/** The connection whose page is open, or none while the groups show. */
const open = ref<string | null>(null);
const openServer = computed(() =>
  open.value === null || !LlmServerIdSchema.safeParse(open.value).success
    ? undefined
    : saved.value?.servers?.find((one) => one.id === open.value),
);
const openService = computed(() =>
  open.value !== null && isRemoteServiceId(open.value) ? open.value : undefined,
);
const serverModels = computed(() => {
  const check = openServer.value === undefined ? undefined : checkOf(openServer.value.id);
  return check?.kind === 'ok' ? check.models : [];
});
const root = ref<HTMLElement | null>(null);

/** ← and Esc come back from the keys page to the groups, the focus on the gear. */
async function closeKeys(): Promise<void> {
  keysPage.close();
  await nextTick();
  root.value?.querySelector<HTMLElement>('[data-testid="source-keys-open"]')?.focus();
}

/** Steps back on a free Esc: from a connection's page, or the keys page, to the groups. */
function escapePage(event: KeyboardEvent): boolean {
  if (!isFreeEscape(event)) {
    return false;
  }
  if (open.value !== null) {
    event.preventDefault();
    open.value = null;
    return true;
  }
  if (keysPage.open) {
    event.preventDefault();
    void closeKeys();
    return true;
  }
  return false;
}

const { onBoxEscape } = useSectionEscape(root, escapePage);
// the page is a visit's state: the next visit to the section opens on its groups
onBeforeUnmount(() => {
  keysPage.close();
});
</script>

<template>
  <c-settings-gate
    :pending="settings.isPending.value"
    :failed="settings.isError.value && settings.data.value === undefined"
  >
    <div
      ref="root"
      class="c-settings-cloud"
      :data-connection="open ?? ''"
      :data-page="keysPage.open ? 'source-keys' : undefined"
      data-testid="settings-cloud"
      @keydown.esc="onBoxEscape"
    >
      <c-cloud-server
        v-if="openServer !== undefined && saved !== null"
        :server="openServer"
        :saved="saved"
        :check="line"
        :models="serverModels"
        :commit="commit"
        :read-only="readOnly"
        @back="open = null"
      />
      <c-cloud-service
        v-else-if="openService !== undefined"
        :id="openService"
        :models="remoteModels"
        @back="open = null"
      />
      <c-cloud-connection v-else-if="open !== null" :id="open" @back="open = null" />
      <slot v-else-if="keysPage.open" name="keys-page" :back="() => void closeKeys()" />
      <c-page v-else>
        <c-cloud-assistant
          v-if="saved !== null"
          :saved="saved"
          :checks="checkOf"
          :commit="commit"
          :read-only="readOnly"
          @open="(id) => (open = id)"
        />
        <c-cloud-diffusion :models="remoteModels" @open="(id) => (open = id)" />
        <slot name="keys" />
      </c-page>
    </div>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
.c-settings-cloud
  min-height: 100%
</style>
