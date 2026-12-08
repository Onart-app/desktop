<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

import { lanDescription, RIGHTS_WORDS, useRemoteRights } from '../../entities/settings/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useSectionEscape } from '../../features/settings-nav/index.ts';
import { isFreeEscape, portFieldListeners } from '../../shared/lib/index.ts';
import {
  CAddressCell,
  CButton,
  CField,
  CPage,
  CPageRow,
  CSettingRow,
  CSettingsGate,
  CSwitch,
} from '../../shared/ui/index.ts';
import CNetworkAct from './c-network-act/index.vue';
import CNetworkPassword from './c-network-password/index.vue';
import CNetworkPasswordField from './c-network-password-field/index.vue';
import CNetworkNote from './c-network-note/index.vue';
import CRightsPage from './c-rights-page/index.vue';
import CRootStepsPage from './c-root-steps-page/index.vue';
import { PORT_PLACEHOLDER, isPhoneForm, networkFacts, rootWords } from './network-view.ts';
import { useNetwork } from './use-network.ts';

/**
 * The «Мережа» section of the settings page: how other devices reach the studio, a `c-page` of rows. The form follows the HOST,
 * not the width (the network is this PC's to change). On this PC everything is in sight at once, whatever the switch says: three rows of two cells, then one full-width row.
 * Row one: «Доступ з інших пристроїв» (a `c-setting-row` with a description and a `c-switch`, one `settings.set` per pick, its first enable asking the password first) | «Адреса для інших
 * пристроїв» (a click copies it, the QR button hangs on its end; it reads in the tertiary tone while the access is off, since it does not answer yet); row two:
 * «Авторизація» (the password switch) | «Пароль» (the masked field with the eye, which commits on focus leaving or Enter, Esc takes the edit back, and works whether the switch is on or off); row three:
 * «Адреса на ПК» (the name while the studio holds it, else 127.0.0.1; a click copies it too, with «Відкрити в браузері» on its end) | «Порт» (a `c-field` cell, committed on focus leaving
 * or Enter, a refusal keeps the typed text). The last row, «Що можна з інших пристроїв», says in its description which rights are on and its gear opens the page of the five rights (`c-rights-page`) in place
 * of the rows (← or Esc comes back, focus returns to the gear); another device sees the same row and the page with its switches disabled. The switches and the port act at once:
 * the note (on the switch row's description line, on the port's label line), right-aligned, says what works now («Лише цей ПК»),
 * why the studio closed the access by itself or «Задано під час запуску» for a `--port` process, which never takes them; there is no
 * toast. Opened from another device, the section shows the address in use, the password switch's value as a fact row and the rights row. The page places it and draws the title.
 * The root's row (shown once the studio made its root) carries a quiet «Як встановити» before the download: it opens the steps page (`c-root-steps-page`) the same way, on every device.
 * Test ids: `settings-network` (the root, `data-page` `rights` or `root-steps` while a page is open), `network-rights`, `network-rights-open`, `network-root-steps-open`.
 */
const t = () => w().web.widgets.cSettingsNetwork;
const network = useNetwork();
const { settings } = network;
const { text: portText } = network.port;
const remote = useRemoteRights();
/** The facts about the network, a tooltip of the switch row (no instruction lines on the page, ui-look). */
const factsHint = () => networkFacts().join('. ');
const phoneForm = isPhoneForm(window.location.hostname);
const origin = window.location.origin;

const { onKeydown: onPortKeydown, onFocusOut: onPortFocusOut } = portFieldListeners(() =>
  network.port.commit(),
);

// ---- the pages of the rights and of the root's steps, a second level in place of the rows ----
const root = ref<HTMLElement | null>(null);
type SecondPage = 'rights' | 'root-steps';
const secondPage = ref<SecondPage | null>(null);
/** The control that opened each page: the focus returns to it. */
const OPENER: Record<SecondPage, string> = {
  rights: 'network-rights-open',
  'root-steps': 'network-root-steps-open',
};

/** The gear opens the rights, «Як встановити» the steps. */
function openPage(page: SecondPage): void {
  secondPage.value = page;
}

/** ← and Esc come back to the rows, the focus on the control that opened the page. */
async function closePage(): Promise<void> {
  const page = secondPage.value;
  secondPage.value = null;
  await nextTick();
  if (page !== null) {
    root.value?.querySelector<HTMLElement>(`[data-testid="${OPENER[page]}"]`)?.focus();
  }
}

/** A free Esc closes the open page; a field's own Esc (a draft taken back) has been heard before. */
function escapePage(event: KeyboardEvent): boolean {
  if (secondPage.value !== null && isFreeEscape(event)) {
    event.preventDefault();
    void closePage();
    return true;
  }
  return false;
}

const { onBoxEscape } = useSectionEscape(root, escapePage);
const pageAttr = computed(() => secondPage.value ?? '');
</script>

<template>
  <c-settings-gate :pending="settings.isPending.value" :failed="settings.isError.value">
    <div
      ref="root"
      class="c-settings-network"
      :data-page="pageAttr"
      data-testid="settings-network"
      @keydown.esc="onBoxEscape"
    >
      <c-rights-page v-if="secondPage === 'rights'" @back="() => void closePage()" />
      <c-root-steps-page v-else-if="secondPage === 'root-steps'" @back="() => void closePage()" />
      <c-page v-else>
        <template v-if="!phoneForm">
          <c-page-row :cells="2" data-testid="network-grid">
            <c-setting-row
              :title="w().common.lanAccess"
              :description="lanDescription()"
              data-testid="network-lan"
            >
              <template #note>
                <c-network-note :note="network.lanNote.value" data-testid="network-lan-note" />
              </template>
              <c-switch
                :label="w().common.lanAccess"
                :model-value="network.lan.value"
                :title="factsHint()"
                data-testid="network-lan-switch"
                @update:model-value="(value) => void network.setLan(value)"
              />
            </c-setting-row>
            <c-address-cell
              :label="t().addressOthers"
              copyable
              qr
              :dim="!network.listening.value"
              :address="network.address.value"
              data-testid="network-others"
              @copy="() => void network.copyAddress()"
            />
          </c-page-row>
          <c-page-row :cells="2">
            <c-network-password :password="network.password" />
            <c-network-password-field :password="network.password" />
          </c-page-row>
          <c-page-row :cells="2">
            <c-address-cell
              :label="t().addressPc"
              copyable
              openable
              :address="network.pcUrl.value"
              data-testid="network-pc"
              @copy="() => void network.copyPc()"
              @open="network.openPc"
            />
            <c-field
              v-model="portText"
              cell
              numeric
              clear-on-focus
              :clear-row="false"
              :label="t().port"
              :placeholder="PORT_PLACEHOLDER"
              data-testid="network-port"
              @focusout="onPortFocusOut"
              @keydown="onPortKeydown"
              @keydown.esc="network.port.onEscape"
            >
              <template #facts>
                <c-network-note :note="network.portNote.value" data-testid="network-port-note" />
              </template>
            </c-field>
          </c-page-row>
        </template>
        <template v-else>
          <c-page-row :cells="1">
            <c-address-cell
              :label="t().addressThis"
              :address="origin"
              data-testid="network-origin"
            />
          </c-page-row>
          <c-page-row :cells="1">
            <c-network-password :password="network.password" readonly />
          </c-page-row>
        </template>
        <template v-if="network.rootFingerprint.value !== undefined">
          <c-page-row key="root" :cells="1">
            <c-network-act
              :title="rootWords().title"
              :description="rootWords().description"
              icon="download"
              :label="rootWords().download"
              test-id="network-root"
              button-test-id="network-root-download"
              @act="network.downloadRoot"
            >
              <template #aside>
                <c-button
                  compact
                  quiet
                  data-testid="network-root-steps-open"
                  @click="openPage('root-steps')"
                >
                  {{ rootWords().howTo }}
                </c-button>
              </template>
            </c-network-act>
          </c-page-row>
          <c-page-row key="root-fingerprint" :cells="1">
            <c-address-cell
              :label="rootWords().fingerprint"
              copyable
              wrap
              :address="network.rootFingerprint.value"
              data-testid="network-root-fingerprint"
              @copy="() => void network.copyFingerprint()"
            />
          </c-page-row>
        </template>
        <c-page-row key="rights" :cells="1">
          <c-network-act
            :title="RIGHTS_WORDS.title"
            :description="remote.summary.value"
            icon="settings"
            :label="RIGHTS_WORDS.title"
            test-id="network-rights"
            button-test-id="network-rights-open"
            @act="openPage('rights')"
          />
        </c-page-row>
      </c-page>
    </div>
  </c-settings-gate>
</template>
