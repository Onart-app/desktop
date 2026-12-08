<script setup lang="ts">
import { REMOTE_PROVIDER_FACTS, REMOTE_SERVICE_IDS } from '@onart/contracts';
import { computed, onMounted, ref } from 'vue';

import { checkMark, checkText } from '../../../../entities/llm/index.ts';
import { w } from '../../../../shared/i18n/index.ts';
import {
  CButton,
  CConnRow,
  CField,
  CIcon,
  CSecretField,
  CSourceChoice,
  CTooltip,
} from '../../../../shared/ui/index.ts';
import {
  CCloudKey,
  connectionTypeChoices,
  useCloudProviders,
} from '../../../../widgets/c-settings-cloud/index.ts';
import CFirstRunChoice from '../c-first-run-choice/index.vue';
import { useAssistantConnect } from '../use-assistant-connect.ts';

import type { RemoteServiceId } from '@onart/contracts';

/**
 * `<c-first-run-servers :local-assistant="…" />` — the second screen's body, the servers a person connects with their own key, in two groups on the window's one left line.
 * «Сервери зображень»: one row of two cells parted by a vertical hairline — the choice of the image service (`c-first-run-choice`: «Провайдер» over the chosen service's name, the logo button
 * opening the menu of every service with its logo, name and what it gives, a connected one saying so) and its «Ключ API» (write-only: sent when the field is left or on Enter, «Перевіряю ключ»
 * while it is checked, «Ключ не підійшов» when refused, «Де взяти ключ» a link to the service's page) — then a row of each connected service. «Сервери асистента»: [«Сервер» with its state mark | «Ключ API»]
 * and «Підключитися» at the head's end, then a row of each connected server of the assistant. A connected server is a `c-conn-row` with a check and «Підключено»: the row is no press here.
 * `localAssistant`: an assistant of the studio's own is installed or on its way (the server then does not take the assistant's source). Test ids: `servers-service`, `servers-image-key`,
 * `servers-llm-url`, `servers-llm-key`, `servers-llm-connect`, `conn-<id>`.
 */
const props = defineProps<{ localAssistant: boolean }>();

const t = () => w().web.widgets.cSettingsCloud;
const sources = () => w().web.widgets.cSettingsSources;
const words = () => w().web.pages.pSettings.firstRun;
const images = useCloudProviders();
const assistant = useAssistantConnect(() => props.localAssistant);

/** The service the choice is on: the services only (a protocol has no cell here). */
const service = computed<RemoteServiceId>(
  () => REMOTE_SERVICE_IDS.find((id) => id === images.chosenId.value) ?? REMOTE_SERVICE_IDS[0],
);
onMounted(() => {
  if (service.value !== images.chosenId.value) {
    void images.choose(service.value);
  }
});
const nameOf = (id: RemoteServiceId): string => w().common.remoteProviders[id];
const choices = computed(() =>
  connectionTypeChoices<RemoteServiceId>(
    nameOf,
    (id) => (images.isConnected(id) ? t().connected : t().providerMetas[id]),
    REMOTE_SERVICE_IDS,
  ),
);
const keyPage = computed(() => REMOTE_PROVIDER_FACTS[service.value].keyPage);
const field = computed(() => images.chosen.value);
const connected = computed(() =>
  images.connected.value.flatMap((one) =>
    REMOTE_SERVICE_IDS.find((id) => id === one.id) === undefined ? [] : [one.id as RemoteServiceId],
  ),
);

const mark = computed(() => ({
  ...checkMark(assistant.line.value, assistant.checking.value, false),
  text: assistant.checking.value ? '…' : checkText(assistant.line.value),
}));
const markEl = ref<HTMLElement | null>(null);
</script>

<template>
  <div class="c-first-run-servers" data-testid="servers-step">
    <section class="c-first-run-servers__group" data-testid="servers-images">
      <header class="c-first-run-servers__head">
        <h3 class="c-first-run-servers__title">{{ t().imageServers }}</h3>
        <p class="c-first-run-servers__line">{{ words().imagesLine }}</p>
      </header>
      <div class="c-first-run-servers__body">
        <div class="c-first-run-servers__cells">
          <c-first-run-choice
            class="c-first-run-servers__cell_first"
            :label="t().chooseProvider"
            :name="nameOf(service)"
          >
            <c-source-choice
              :choices="choices"
              :chosen="service"
              :label="t().connectionType"
              data-testid="servers-service"
              @pick="(value) => void images.choose(value as RemoteServiceId)"
            />
          </c-first-run-choice>
          <c-cloud-key
            v-if="field !== undefined"
            :key="service"
            class="c-first-run-servers__cell_last"
            :field="field"
            :placeholder="field.view().keySet ? t().keySet : t().keyNone"
            test-id="servers-image-key"
          >
            <template #facts>
              <span
                v-if="field.pending.value"
                class="c-first-run-servers__checking"
                role="status"
                data-testid="servers-image-key-checking"
                >{{ words().checking }}</span
              >
              <a
                v-else-if="keyPage !== undefined"
                class="c-first-run-servers__link"
                :href="keyPage"
                target="_blank"
                rel="noopener noreferrer"
                >{{ t().getKey }}<c-icon name="external-link"
              /></a>
            </template>
          </c-cloud-key>
        </div>
        <c-conn-row
          v-for="id in connected"
          :key="id"
          :name="nameOf(id)"
          :mark="id"
          :facts="[t().providerMetas[id]]"
          :end="t().connected"
          :test-id="id"
          data-edge-free="a service without a logo file shows its initial, a letter centred in the logo's box"
        />
      </div>
    </section>

    <section
      class="c-first-run-servers__group c-first-run-servers__group_next"
      data-testid="servers-assistant"
    >
      <header class="c-first-run-servers__head c-first-run-servers__head_act">
        <div class="c-first-run-servers__words">
          <h3 class="c-first-run-servers__title">{{ t().assistantServers }}</h3>
          <p class="c-first-run-servers__line">{{ words().assistantLine }}</p>
        </div>
        <c-button
          compact
          quiet
          class="c-first-run-servers__act"
          :busy="assistant.checking.value"
          data-testid="servers-llm-connect"
          @click="() => void assistant.connect()"
          >{{ t().connect }}</c-button
        >
      </header>
      <div class="c-first-run-servers__body">
        <div class="c-first-run-servers__cells">
          <c-field
            v-model="assistant.url.value"
            class="c-first-run-servers__cell_first"
            cell
            :label="t().server"
            placeholder="http://127.0.0.1:8080/v1"
            data-testid="servers-llm-url"
            @keydown.enter="() => void assistant.connect()"
          >
            <template
              v-if="assistant.url.value !== '' && assistant.line.value.kind !== 'none'"
              #state
            >
              <span
                ref="markEl"
                class="c-first-run-servers__mark"
                :class="`c-first-run-servers__mark_${mark.tone}`"
                :role="mark.tone === 'bad' ? 'alert' : 'status'"
                :aria-label="mark.text"
              >
                <c-icon :name="mark.icon" />
                <c-tooltip :target="markEl" :text="mark.text" />
              </span>
            </template>
          </c-field>
          <c-secret-field
            v-model="assistant.key.value"
            class="c-first-run-servers__cell_last"
            :label="t().apiKey"
            :placeholder="t().keyNone"
            :stored="false"
            :forget-label="t().forgetKey"
            :show-label="sources().showKey"
            :hide-label="sources().hideKey"
            test-id="servers-llm-key"
            @keydown.enter="() => void assistant.connect()"
          />
        </div>
        <c-conn-row
          v-for="server in assistant.servers.value"
          :key="server.id"
          :name="server.host"
          mark="openai-compatible"
          :facts="[server.address]"
          :end="t().connected"
          :test-id="server.id"
          data-edge-free="a host without a logo file shows its initial, a letter centred in the logo's box"
        />
      </div>
    </section>
  </div>
</template>

<style lang="sass" scoped>
// two groups, parted by 16, a step below the 24 that parts the screen's body from its head; inside each, the head and its body are 8 apart
.c-first-run-servers__group_next
  margin-top: space(4)

.c-first-run-servers__head
  display: flex
  flex-direction: column
  gap: space(1)
  margin-bottom: space(2)

.c-first-run-servers__head_act
  flex-direction: row
  align-items: center
  justify-content: space-between
  gap: space(3)

.c-first-run-servers__words
  display: flex
  flex-direction: column
  gap: space(1)
  min-width: 0

// a quiet button closing the head's line: its inset bleeds outside the right line
.c-first-run-servers__act
  margin-inline-end: calc(-1 * #{space(3)})

.c-first-run-servers__title
  margin: 0
  +text(value)

.c-first-run-servers__line
  margin: 0
  +text(label)

// the connected rows stand on the window's one left line: no page inset of their own
.c-first-run-servers__body
  --page-inset-x: 0
  +hairline(top)

// a row of two cells parted by the vertical hairline: the first cell's text stands on the left line, the last one's end on the right
.c-first-run-servers__cells
  display: grid
  grid-template-columns: repeat(2, minmax(0, 1fr))
  --page-inset-x: #{space(4)}
  +hairline(bottom)
  // the cells stack on a phone, a hairline between
  +phone
    grid-template-columns: minmax(0, 1fr)

// inside the row, so they outweigh the cells' own insets
.c-first-run-servers__cells .c-first-run-servers__cell_first
  padding-left: 0
  +phone
    padding-right: 0

.c-first-run-servers__cells .c-first-run-servers__cell_last
  padding-right: 0
  +hairline(left)
  +phone
    padding-left: 0
    box-shadow: none
    +hairline(top)

.c-first-run-servers__checking
  +cell-facts

.c-first-run-servers__link
  display: inline-flex
  align-items: center
  gap: space(1)
  +cell-facts

.c-first-run-servers__mark
  display: inline-flex
  align-items: center

.c-first-run-servers__mark_ok
  color: signal(success)

.c-first-run-servers__mark_bad
  +alert-icon

.c-first-run-servers__mark_quiet
  +tone(2, icon)
</style>
