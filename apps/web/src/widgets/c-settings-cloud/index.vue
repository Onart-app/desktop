<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue';

import { useHelper, useServerCheck } from '../../entities/llm/index.ts';
import { useSettingsReadOnly, useSourceKeysPage } from '../../entities/settings/index.ts';
import { useSectionEscape } from '../../features/settings-nav/index.ts';
import { isFreeEscape } from '../../shared/lib/index.ts';
import { CPage, CSettingsGate } from '../../shared/ui/index.ts';
import CCloudAssistant from './c-cloud-assistant/index.vue';
import CCloudConnection from './c-cloud-connection/index.vue';
import CCloudDiffusion from './c-cloud-diffusion/index.vue';

/**
 * The «Хмарні моделі» section of the settings modal: the models of servers of someone else's, one `c-page` of rows with two groups, no raised block — the assistant's server on the OpenAI protocol
 * («Мовні моделі», `c-cloud-assistant`: [Сервер | Ключ API], the knobs the server reports, the limit of a priced server, «Підключитися» at the head's end; the connection check, `useServerCheck`, runs while this section shows, as it does while the assistant's catalog does)
 * and the image models' servers («Моделі зображень», `c-cloud-diffusion`: the connection-type selector with its key, or with the address and key of a protocol, the connections, and the limit with the agents' spending switch). Every change is one `settings.set`; the view follows `settings.changed`. Another device without the right
 * reads the same rows as facts and changes nothing (`useSettingsReadOnly`).
 * A connection of a protocol opens as a page of its own in place of the groups (`c-cloud-connection`, ← «Назад» or a free Esc comes back). The last row is «Ключі джерел» (the `keys` slot: the page assembles it from `c-settings-sources`, a widget never imports a sibling): its gear opens the keys page
 * (the `keys-page` slot, in place of the groups, through the store `useSourceKeysPage`; ← or a free Esc comes back, the focus on the gear, leaving the section closes it; a catalog page's «Додати ключ» opens it at its cell). Test ids: `settings-cloud` (the root, with `data-connection` and `data-page`), `llm-external` and `diffusion-server` (the groups).
 */
defineSlots<{ keys?: () => unknown; 'keys-page'?: (props: { back: () => void }) => unknown }>();
const { settings, saved, commit } = useHelper();
const keysPage = useSourceKeysPage();
const { line, checking, verify, recheck } = useServerCheck({ saved, commit });
const readOnly = useSettingsReadOnly();

/** The connection whose page is open, or none while the groups show. */
const open = ref<string | null>(null);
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
      <c-cloud-connection v-if="open !== null" :id="open" @back="open = null" />
      <slot v-else-if="keysPage.open" name="keys-page" :back="() => void closeKeys()" />
      <c-page v-else>
        <c-cloud-assistant
          v-if="saved !== null"
          :saved="saved"
          :check="line"
          :checking="checking"
          :commit="commit"
          :read-only="readOnly"
          @verify="() => void verify()"
          @recheck="() => void recheck()"
        />
        <c-cloud-diffusion @open="(id) => (open = id)" />
        <slot name="keys" />
      </c-page>
    </div>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
.c-settings-cloud
  min-height: 100%
</style>
