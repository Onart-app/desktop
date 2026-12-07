<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, ref, watch } from 'vue';

import CIconButton from '../c-icon-button/index.vue';
import CPopover from '../c-popover/index.vue';
import CQr from '../c-qr/index.vue';
import { useHoverOpen } from '../hover-open.ts';

/** The default panel's width in px: a 240 px code, large enough to scan from a sofa, and the panel's padding on both sides. */
const PANEL_WIDTH = 272;

/**
 * `<c-qr-button text="http://192.168.1.20:9240" />` — the `qr-code` icon button with a panel that opens on hover (after the tooltip's
 * delay, `useHoverOpen`) and stays while the pointer is on the button or the panel; a click pins it, Esc and a press outside close it,
 * and a touch screen, which has no hover, opens it pinned. The default panel holds only the QR code of `text`; the default slot puts
 * other content in the panel instead (the top bar's popover, with its `width`). `anchorEl` hangs the panel from another element and
 * opens it pinned (the bar's «⋯», while the icon is not in the bar). `open` is the panel's state, for an owner that reacts to it.
 * `testPrefix` names the button `<prefix>-trigger` and the panel `<prefix>-panel`. `focus()` is exposed, for the owner that hands the
 * focus back. The parent places the button (a cell's trailing slot).
 */
const props = withDefaults(
  defineProps<{
    /** What the default panel's code says (an address). */
    text?: string | undefined;
    /** The button's accessible name and tooltip, and the panel's. */
    label?: string | undefined;
    /** The panel's width on a desktop, in px. */
    width?: number;
    /** What the panel hangs from instead of the button. */
    anchorEl?: HTMLElement | null | undefined;
    testPrefix?: string;
  }>(),
  {
    text: undefined,
    width: PANEL_WIDTH,
    anchorEl: undefined,
    testPrefix: 'qr-button',
  },
);

const nameShown = computed(() => props.label ?? w().web.entities.workspace.look.icons['qr-code']);
const open = defineModel<boolean>('open', { default: false });

const button = ref<InstanceType<typeof CIconButton> | null>(null);
const buttonEl = (): HTMLElement | null => (button.value?.$el as HTMLElement | undefined) ?? null;
const anchor = ref<HTMLElement | null>(null);
const hover = useHoverOpen(open);

watch(open, (now) => {
  if (now) {
    anchor.value = props.anchorEl ?? buttonEl();
    if (props.anchorEl != null) {
      // opened from the bar's «⋯»: pinned, there is no icon under the pointer to keep it open
      hover.pin();
    }
    // the button's tooltip arms at the hover timer's moment: a pointerdown dismisses it, so the panel does not sit under a hint
    buttonEl()?.dispatchEvent(new Event('pointerdown'));
  } else {
    hover.closed();
  }
});

defineExpose({
  /** Puts the focus where the panel hangs from (the button, or `anchorEl`). */
  focus: (): void => {
    (props.anchorEl ?? buttonEl())?.focus({ preventScroll: true });
  },
});
</script>

<template>
  <c-icon-button
    ref="button"
    icon="qr-code"
    :label="nameShown"
    :pressed="open"
    aria-haspopup="dialog"
    :aria-expanded="open"
    :data-testid="`${testPrefix}-trigger`"
    v-on="hover.onButton"
  />
  <c-popover v-model:open="open" :anchor="anchor" :label="nameShown" :width="width">
    <div :data-testid="`${testPrefix}-panel`" v-on="hover.onPanel">
      <slot>
        <div v-if="text !== undefined" class="c-qr-button__box">
          <c-qr class="c-qr-button__code" :text="text" :data-testid="`${testPrefix}-code`" />
        </div>
      </slot>
    </div>
  </c-popover>
</template>

<style lang="sass" scoped>
// the default panel: the popover has no padding of its own, so the code stands in a padded box
.c-qr-button__box
  padding: space(4)

// the code fills the box: the svg keeps its square through its viewBox
.c-qr-button__code
  display: block
  width: 100%
  height: auto
  aspect-ratio: 1
</style>
