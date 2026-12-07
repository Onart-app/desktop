<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref, watch } from 'vue';

import {
  lanDescription,
  useAddress,
  useLanAskStore,
  useLanSwitch,
} from '../../../entities/settings/index.ts';
import { useCloseOnSettings, useSettingsNav } from '../../../features/settings-nav/index.ts';
import { isLoopbackHost } from '../../../shared/lib/index.ts';
import { CAddressCell, CQr, CQrButton, CSettingRow, CSwitch } from '../../../shared/ui/index.ts';
import { QR_ENTRY } from '../more-entries.ts';

/** The panel's width on a desktop, in px: the code fills it, the addresses and their buttons share its lines. */
const PANEL_WIDTH = 320;

/**
 * `<c-phone-qr />` — the top bar's «open the studio on the phone» icon (next to the gear) and its popover. The
 * popover holds, in this order and nothing else: the «Доступ з інших пристроїв» switch row, the same one as «Мережа»'s (ONE
 * `settings.set {network:{lan}}` per press, `useLanSwitch` of `entities/settings`; the first enable goes through the same password
 * ask as «Мережа»'s: it opens that section), whose state words («Лише цей ПК», «Задано під час запуску») are the switch's tooltip;
 * the QR code, large enough to scan at arm's length; and two address cells with one button each at one x: «Адреса на ПК» with
 * `external-link` and «Адреса для інших пристроїв» with `copy`. While the access is off (`networkInForce.lan`, what works now) the
 * code and the other devices' address stay in place, dim, so nothing moves when the switch flips. The popover opens on hover (after
 * the tooltip's delay) and stays while the pointer is on the button or the panel; a click opens it pinned. On this PC the icon always
 * shows, even while the access is off, so the switch can be reached; on the phone itself (any host but this PC's own: it is already
 * there) it draws nothing.
 */
const network = useLanSwitch();
const { address, pcUrl, copyAddress, openPc } = useAddress();
const noteText = computed(() => network.note.value.parts.join(' | '));
const onThePhone = !isLoopbackHost(window.location.hostname);
const shown = !onThePhone;
/** The code and the other devices' address answer while the access is in force (the process listens on the network now). */
const inForce = computed(() => network.inForce.value?.lan === true);

defineProps<{
  /** What the panel hangs from instead of its own icon: the phone layout's menu button, while the icon is not drawn in the bar. */
  anchorEl?: HTMLElement | null | undefined;
}>();
const open = defineModel<boolean>('open', { default: false });
const trigger = ref<InstanceType<typeof CQrButton> | null>(null);

// the settings window is the one layer over the page: opening it closes the panel. The panel's own element had the focus, so when the
// window closes again (after the page hands focus back to the element it remembered, which is gone with the panel) the focus goes to
// the panel's anchor, where it came from
const settings = useSettingsNav();
const asked = useLanAskStore();
let closedBySettings = false;

/**
 * The first enable asks for the password, which the «Мережа» section draws: the ask is left there and the section opens (the access
 * stays off until the password is saved).
 */
function askPassword(): void {
  asked.pending = true;
  settings.open('other', 'network');
}
useCloseOnSettings(() => {
  closedBySettings = closedBySettings || open.value;
  open.value = false;
});
watch(settings.isOpen, (opened) => {
  if (!opened) {
    // an ask the section never took (it did not mount) must not open its form the next time the section does
    asked.pending = false;
  }
  if (opened || !closedBySettings) {
    return;
  }
  closedBySettings = false;
  setTimeout(() => {
    trigger.value?.focus();
  }, 0);
});
</script>

<template>
  <div v-if="shown" class="c-phone-qr" data-testid="phone-qr">
    <c-qr-button
      ref="trigger"
      v-model:open="open"
      :label="QR_ENTRY.label"
      :width="PANEL_WIDTH"
      :anchor-el="anchorEl"
      test-prefix="phone-qr"
    >
      <div class="c-phone-qr__body" :style="{ '--qr-max': `${PANEL_WIDTH}px` }">
        <c-setting-row
          :title="w().common.lanAccess"
          :description="lanDescription()"
          data-testid="phone-qr-lan"
        >
          <c-switch
            :label="w().common.lanAccess"
            :title="noteText || undefined"
            :model-value="network.lan.value"
            data-testid="phone-qr-lan-switch"
            @update:model-value="(value) => void network.askLan(value, askPassword)"
          />
        </c-setting-row>
        <div v-if="address !== undefined" class="c-phone-qr__code-box">
          <c-qr
            class="c-phone-qr__code"
            :class="{ 'c-phone-qr__code_dim': !inForce }"
            :text="address"
            data-testid="phone-qr-code"
          />
        </div>
        <c-address-cell
          :label="w().web.widgets.cTopBar.phoneAddress.pc"
          openable
          :address="pcUrl"
          data-testid="phone-qr-pc"
          @open="openPc"
        />
        <c-address-cell
          :label="w().web.widgets.cTopBar.phoneAddress.others"
          copy-button
          :dim="!inForce"
          :address="address"
          data-testid="phone-qr-address"
          @copy="() => void copyAddress()"
        />
      </div>
    </c-qr-button>
  </div>
</template>

<style lang="sass" scoped>
.c-phone-qr
  display: flex
  flex: none
  align-items: center

// the switch row and the cells stand flush to the panel's edges, each with its own padding
.c-phone-qr__body
  padding: 0

// the code fills the panel inside its gutters (the svg keeps its square through its viewBox); it stays while the access is off
.c-phone-qr__code-box
  max-width: var(--qr-max)
  padding: space(2) space(4)
  margin-inline: auto

.c-phone-qr__code
  width: 100%
  height: auto
  aspect-ratio: 1

.c-phone-qr__code_dim
  opacity: .45
</style>
