<script setup lang="ts">
import { REMOTE_PROTOCOL_IDS, REMOTE_PROVIDER_FACTS, REMOTE_PROVIDER_IDS } from '@onart/contracts';
import { computed, shallowReactive } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import {
  CButton,
  CField,
  CIcon,
  CPageGroup,
  CPageRow,
  CProviderLogo,
  CSecretField,
  CSettingRow,
  CSourceChoice,
  CSwitch,
  CTooltip,
  CIconButton,
} from '../../../shared/ui/index.ts';
import CSpendLimit from '../c-spend-limit/index.vue';
import { connectionTypeChoices } from '../connection-types.ts';
import { useConnectForm } from '../use-cloud-connections.ts';
import { useCloudProviders } from '../use-cloud-providers.ts';

import type { RemoteProviderId, RemoteProtocolId } from '@onart/contracts';
import type { ComponentPublicInstance } from 'vue';

/**
 * `<c-cloud-diffusion />` — the image models' group of «Хмарні моделі», a page item beside the assistant's (`c-page-group`, no block of its own): the head «Моделі зображень», one two-cell row — [the connection-type selector | the chosen type's «Ключ API»]
 * with the vertical hairline between (stacked on a phone) — then the connections he has, a row each, and one «Витрати агентів» switch row for every provider. The selector is the catalogs' source choice (`c-source-choice`): an icon button showing the
 * chosen type's logo and a menu of the built types from the contract's table (`connectionTypeChoices`: the services, a separator, the protocols; a connected type says «Підключено» at its row's end), at the cell's right and centred, after one line «Оберіть хмарного провайдера» over the chosen type's name.
 * The key is write-only: the field is always empty, its placeholder says «задано» or «немає», a typed key is sent on `focusout` or Enter and the connection joins the list under the row (the field is empty again), a key its host refused reads «Ключ не підійшов», and
 * «Де взяти ключ» links to the type's key page in a new tab. A connection is a row — its logo, its proper name (its tooltip says what it brings), its note, «Ключ задано» and an icon act that removes it (one `settings.set` that forgets the key); there is no switch:
 * a connection is on while its key is stored. With nothing connected the list is absent (the row above is how one connects). Another device without the right «Налаштування» reads the connections and the limit as facts, with no selector, field or act (`useSettingsReadOnly`). The last row is two cells parted by the vertical hairline: the monthly limit for every provider (`c-spend-limit`: «Місячний ліміт, $», empty is no limit, with the month's spent sum on its label line) | the «Витрати агентів» switch.
 * The state lives in `use-cloud-providers.ts`. Test ids: `diffusion-server`, `cloud-type`, `cloud-<id>-key`, `cloud-<id>-key-eye`, `cloud-<id>-key-link`, `cloud-<id>-key-refused`, `cloud-<id>-row`, `cloud-<id>-name`, `cloud-<id>-note`, `cloud-<id>-state`, `cloud-<id>-remove`,`cloud-limit`, `cloud-spent`, `cloud-agents-spend`.
 */
const t = () => w().web.widgets.cSettingsCloud;
const sources = () => w().web.widgets.cSettingsSources;
defineOptions({ pageItem: true });
const emit = defineEmits<{
  /** A connection's row was pressed, or one was just made: its page opens. */
  open: [id: string];
}>();
const {
  chosenId,
  chosen,
  choose,
  connected,
  isConnected,
  connections,
  agentsMaySpend,
  setAgentsMaySpend,
  limit,
  readOnly,
} = useCloudProviders();
const form = useConnectForm((id) => {
  emit('open', id);
});

const nameOf = (id: RemoteProviderId): string => w().common.remoteProviders[id];

/** The protocol the selector is on, or none while it is on a service. */
const protocol = computed<RemoteProtocolId | undefined>(() =>
  REMOTE_PROTOCOL_IDS.find((one) => one === chosenId.value),
);

/** The menu's rows: the table's types, a connected one saying so at the row's end. */
const choices = computed(() =>
  connectionTypeChoices(nameOf, (id) => (isConnected(id) ? t().connected : t().providerMetas[id])),
);

function onPick(value: string): void {
  const id = REMOTE_PROVIDER_IDS.find((one) => one === value);
  if (id !== undefined) {
    form.edit();
    void choose(id);
  }
}

/** The words of a refused check of a connection, on its key's label line. */
const refusalWord = computed(() => {
  switch (form.refusal.value) {
    case 'auth':
      return t().keyRefused;
    case 'unreachable':
      return t().serviceUnreachable;
    case 'timeout':
      return t().serviceTimeout;
    case 'redirected':
      return t().serviceRedirects;
    case 'address':
      return t().badAddress;
    case 'failed':
      return t().connectionNotSaved;
    default:
      return undefined;
  }
});

// each connection's name element: the target of its tooltip
const names = shallowReactive(new Map<RemoteProviderId, HTMLElement>());

function holdName(id: RemoteProviderId, element: Element | ComponentPublicInstance | null): void {
  if (element === null) {
    names.delete(id);
  } else {
    names.set(id, element as HTMLElement);
  }
}
</script>

<template>
  <c-page-group :title="t().imageModels" data-testid="diffusion-server">
    <c-page-row v-if="!readOnly" :cells="chosen === undefined ? 1 : 2">
      <div class="c-cloud-diffusion__select">
        <div class="c-cloud-diffusion__select-text">
          <span class="c-cloud-diffusion__select-label">{{ t().chooseProvider }}</span>
          <span class="c-cloud-diffusion__name">{{ nameOf(chosenId) }}</span>
        </div>
        <c-source-choice
          :choices="choices"
          :chosen="chosenId"
          :label="t().connectionType"
          data-testid="cloud-type"
          @pick="onPick"
        />
      </div>
      <c-secret-field
        v-if="chosen !== undefined"
        :key="chosenId"
        v-model="chosen.draft.value"
        v-model:revealed="chosen.shown.value"
        :label="t().apiKey"
        :placeholder="chosen.view().keySet ? t().keySet : t().keyNone"
        :stored="false"
        :forget-label="t().forgetKey"
        :show-label="sources().showKey"
        :hide-label="sources().hideKey"
        :test-id="`cloud-${chosenId}-key`"
        @input="chosen.refused.value = false"
        @focusout="chosen.onFocusOut"
        @keydown="chosen.onKeydown"
      >
        <template #facts>
          <span
            v-if="chosen.refused.value"
            class="c-cloud-diffusion__refused"
            role="alert"
            :data-testid="`cloud-${chosenId}-key-refused`"
            >{{ t().keyRefused }}</span
          >
          <a
            v-else-if="REMOTE_PROVIDER_FACTS[chosenId].keyPage !== undefined"
            class="c-cloud-diffusion__link"
            :href="REMOTE_PROVIDER_FACTS[chosenId].keyPage"
            target="_blank"
            rel="noopener noreferrer"
            :data-testid="`cloud-${chosenId}-key-link`"
            >{{ t().getKey }}<c-icon name="external-link"
          /></a>
        </template>
      </c-secret-field>
    </c-page-row>
    <c-page-row v-if="!readOnly && protocol !== undefined" :cells="3">
      <c-field
        v-model="form.address.value"
        cell
        :label="t().address"
        :placeholder="t().addressExample"
        data-testid="cloud-address"
        @input="form.edit"
        @keydown.enter="() => void form.check(protocol as RemoteProtocolId)"
      />
      <c-secret-field
        v-model="form.key.value"
        v-model:revealed="form.shown.value"
        :label="t().apiKey"
        :placeholder="t().keyNone"
        :stored="false"
        :forget-label="t().forgetKey"
        :show-label="sources().showKey"
        :hide-label="sources().hideKey"
        test-id="cloud-connection-key"
        @input="form.edit"
        @keydown.enter="() => void form.check(protocol as RemoteProtocolId)"
      >
        <template #facts>
          <span
            v-if="refusalWord !== undefined"
            class="c-cloud-diffusion__refused"
            role="alert"
            data-testid="cloud-connection-refused"
            >{{ refusalWord }}</span
          >
        </template>
      </c-secret-field>
      <div class="c-cloud-diffusion__check">
        <c-button
          compact
          quiet
          :busy="form.checking.value"
          :disabled="!form.ready.value || form.checking.value"
          data-testid="cloud-connection-check"
          @click="() => void form.check(protocol as RemoteProtocolId)"
          >{{ t().check }}</c-button
        >
      </div>
    </c-page-row>
    <c-page-row v-for="one in connections" :key="one.id" :cells="1">
      <button
        type="button"
        class="c-cloud-diffusion__connection c-cloud-diffusion__connection_open"
        :disabled="readOnly"
        :data-testid="`cloud-${one.id}-row`"
        @click="emit('open', one.id)"
      >
        <c-provider-logo class="c-cloud-diffusion__logo" :provider="one.type" :tip="false" />
        <span class="c-cloud-diffusion__name" :data-testid="`cloud-${one.id}-name`">{{
          one.host
        }}</span>
        <span class="c-cloud-diffusion__note" :data-testid="`cloud-${one.id}-note`">{{
          one.address
        }}</span>
        <span class="c-cloud-diffusion__state c-cloud-diffusion__state_plain">{{
          t().modelsCount(one.models.length)
        }}</span>
        <c-icon v-if="!readOnly" class="c-cloud-diffusion__chevron" name="chevron-right" />
      </button>
    </c-page-row>
    <c-page-row v-for="provider in connected" :key="provider.id" :cells="1">
      <div class="c-cloud-diffusion__connection" :data-testid="`cloud-${provider.id}-row`">
        <c-provider-logo class="c-cloud-diffusion__logo" :provider="provider.id" :tip="false" />
        <span
          :ref="(element) => holdName(provider.id, element)"
          class="c-cloud-diffusion__name"
          :data-testid="`cloud-${provider.id}-name`"
          >{{ nameOf(provider.id)
          }}<c-tooltip
            :target="names.get(provider.id) ?? null"
            :text="t().providerTips[provider.id]"
        /></span>
        <span class="c-cloud-diffusion__note" :data-testid="`cloud-${provider.id}-note`">{{
          t().providerNotes[provider.id]
        }}</span>
        <span class="c-cloud-diffusion__state" :data-testid="`cloud-${provider.id}-state`">{{
          t().keyIsSet
        }}</span>
        <c-icon-button
          v-if="!readOnly"
          class="c-cloud-diffusion__remove"
          icon="close"
          :label="t().removeConnection"
          :data-testid="`cloud-${provider.id}-remove`"
          @click="() => void provider.forget()"
        />
      </div>
    </c-page-row>
    <c-page-row :cells="2">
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
  </c-page-group>
</template>

<style lang="sass" scoped>
// the selector cell: [one line of hint over the chosen type's name | the type menu's trigger at the cell's right, centred], on the cells' page inset
.c-cloud-diffusion__select
  display: grid
  grid-template-columns: minmax(0, 1fr) size(icon-btn)
  align-items: center
  column-gap: space(3)
  min-height: size(cell-min-h)
  +page-padding

.c-cloud-diffusion__select-text
  display: flex
  flex-direction: column
  min-width: 0

.c-cloud-diffusion__select-label
  +text(label, 2)
  +truncate

// a connection: [its mark | its name over its note | the key's state | its remove act]; the note wraps to two lines at most
.c-cloud-diffusion__connection
  display: grid
  grid-template-columns: size(icon) minmax(0, 1fr) auto auto
  grid-template-areas: 'logo name state act' '. note state act'
  align-items: center
  column-gap: space(3)
  row-gap: space(1)
  min-height: size(cell-min-h)
  +page-padding

.c-cloud-diffusion__connection .c-cloud-diffusion__logo
  grid-area: logo

.c-cloud-diffusion__connection .c-cloud-diffusion__name
  grid-area: name

.c-cloud-diffusion__connection .c-cloud-diffusion__note
  grid-area: note

.c-cloud-diffusion__name
  min-width: 0
  +text(value)
  +truncate

.c-cloud-diffusion__note
  min-width: 0
  +text(hint)
  +line-clamp(2)

// the key's state: a fact in the success tone (green may colour text)
.c-cloud-diffusion__state
  grid-area: state
  +text(label)
  color: signal(success)
  white-space: nowrap

.c-cloud-diffusion__remove
  grid-area: act

// a connection of a protocol: the whole row is the press that opens its page; its count of models is a plain fact, its chevron the way in
.c-cloud-diffusion__connection_open
  width: 100%
  text-align: left

.c-cloud-diffusion__state_plain
  +tone(2)

.c-cloud-diffusion__chevron
  grid-area: act

// the check's cell of the protocol's row: the button on the cells' insets, at the value line
.c-cloud-diffusion__check
  display: flex
  align-items: center
  min-height: size(cell-min-h)
  +page-padding

// the cells stacked (a phone): the note leaves the narrow column under the name and runs the row's whole width
+container-below(panel, panel-model)
  .c-cloud-diffusion__connection
    grid-template-areas: 'logo name state act' 'note note note note'

// the link to the type's key page on the field's facts line: the hint's size in the secondary tone, an icon of the line's height after it
.c-cloud-diffusion__link
  display: inline-flex
  align-items: center
  gap: space(1)
  +text(hint, 2)
  text-decoration: underline
  text-underline-offset: space(.5)
  +can-hover
    &:hover
      +tone(1)

.c-cloud-diffusion__link .c-icon
  width: size(icon-sm)
  height: size(icon-sm)

// a refused key on the field's label line, the refusal's own tone
.c-cloud-diffusion__refused
  +cell-facts(true)
</style>
