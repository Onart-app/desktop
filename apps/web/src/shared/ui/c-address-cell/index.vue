<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, ref } from 'vue';

import { canCopyText } from '../../lib/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CQrButton from '../c-qr-button/index.vue';
import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-address-cell label="Адреса на ПК" :address="address" openable @open="…" />` — an address cell («Мережа», the top bar's QR popover): the
 * label over the address and at most ONE trailing control on the value line, always at the same x. `openable` adds «Відкрити в
 * браузері» (`external-link`, the PC's own address); `copy-button` adds `copy` (the popover, where the code is already in view);
 * `qr` adds the QR button, whose panel holds the code (the address for other
 * devices); `copyable` makes the address itself the copy button (a click copies it; its tooltip says so), alone or beside either control. With none of them it is a fact, selectable (the
 * phone form: «Ця адреса»). There is one address, no list: the PC on several networks shows the home one. No address says «немає
 * мережі», with no control. `dim` reads the address in the tertiary tone: it does not answer yet (the access is off). `wrap` lets a long value
 * (the certificate's fingerprint) take as many lines as it needs, so the whole of it can be compared. The parent places it.
 */
const props = defineProps<{
  /** The address in view, or undefined when there is none. */
  address: string | undefined;
  /** The label over the address. */
  label: string;
  /** The address is the copy button. */
  copyable?: boolean;
  /** The trailing control is «Відкрити в браузері». */
  openable?: boolean;
  /** The trailing control is the `copy` button (only where the page has a clipboard). */
  copyButton?: boolean;
  /** The trailing control is the QR button. */
  qr?: boolean;
  /** The tertiary tone: the address does not answer yet. */
  dim?: boolean;
  /** The value wraps over lines instead of ending in «…» (a fingerprint, which is read whole to be compared). */
  wrap?: boolean;
}>();
const valueEl = ref<HTMLElement | null>(null);
const emit = defineEmits<{
  copy: [];
  open: [];
}>();
// the address is the copy button only where the page has a clipboard
const copies = computed(() => props.copyable === true && canCopyText());
const copyShown = computed(() => props.copyButton === true && canCopyText());
const trailing = computed(
  () =>
    props.address !== undefined &&
    (props.openable === true || copyShown.value || props.qr === true),
);
</script>

<template>
  <div class="c-address-cell" data-testid="network-address">
    <div class="c-address-cell__cell">
      <span class="c-address-cell__label">{{ label }}</span>
      <component
        :is="copies && address !== undefined ? 'button' : 'span'"
        ref="valueEl"
        class="c-address-cell__value"
        :class="{
          'c-address-cell__value_empty': address === undefined,
          'c-address-cell__value_dim': dim === true,
          'c-address-cell__value_copy': copies && address !== undefined,
        }"
        :type="copies && address !== undefined ? 'button' : undefined"
        data-testid="network-address-value"
        @click="copies && address !== undefined ? emit('copy') : undefined"
      >
        <span
          class="c-address-cell__text"
          :class="{ 'c-address-cell__text_wrap': wrap === true }"
          data-testid="network-address-text"
          >{{ address ?? w().web.shared.ui.addressCell.noNetwork }}</span
        >
      </component>
      <c-tooltip
        v-if="copies && address !== undefined"
        :target="valueEl"
        :text="w().common.copyHint"
      />
      <span v-if="trailing" class="c-address-cell__trailing">
        <c-icon-button
          v-if="openable"
          icon="external-link"
          :label="w().shell.tray.openBrowser"
          data-testid="network-address-open"
          @click="emit('open')"
        />
        <c-icon-button
          v-else-if="copyShown"
          icon="copy"
          :label="w().web.shared.ui.addressCell.copyAddress"
          data-testid="network-address-copy"
          @click="emit('copy')"
        />
        <c-qr-button v-else :text="address" :label="w().web.shared.ui.qrAddress" />
      </span>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the cell grid; the address is text, so no hover tint, and it can be selected
.c-address-cell__cell
  +cell
  user-select: text
  +still

.c-address-cell__label
  +cell(label)

.c-address-cell__value
  +cell(value)
  display: flex
  align-items: center
  justify-self: start
  max-width: 100%

.c-address-cell__text
  min-width: 0
  +truncate

// read whole: the value takes the lines it needs and breaks anywhere
.c-address-cell__text_wrap
  overflow: visible
  text-overflow: clip
  white-space: normal
  overflow-wrap: anywhere

// the address that copies: a click on the text, no box around it
.c-address-cell__value_copy
  padding: 0
  border: 0
  background: none
  cursor: pointer
  text-align: left
  +transition(color)
  +can-hover
    &:hover
      +tone(1)

.c-address-cell__value_dim,
.c-address-cell__value_empty
  +tone(3)

// the one trailing control: the 32 px button hangs over the 20 px value row without making it taller
.c-address-cell__trailing
  +cell-button-slot
</style>
