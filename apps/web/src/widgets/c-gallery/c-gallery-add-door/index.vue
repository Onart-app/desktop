<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CButton, CIcon, CTooltip } from '../../../shared/ui/index.ts';

const PASTE_KEYS = shortcutKeys('gallery.paste');

/** The gallery's words, read while drawing. */
const t = () => w().web.widgets.cGallery;

/**
 * `<c-gallery-add-door :busy :phone :labelled @pick="…" />` — «Додати зображення» (moved from a bar on the
 * bottom axis). Built on the primary `c-button` (white, `on-light()` ink), so it is the one filled control of its place:
 * - Over the pictures (the default, on the PC and the phone alike) it is a white square with the `ref-add` icon alone, the size of the parameters foot's buttons
 *   (`generate`, the assistant's square beside «Згенерувати») with the icon centred in it; the parent puts it in the gallery's bottom
 *   right corner at the foot's insets. No label and no keycaps in sight: its tooltip says «Додати зображення» with the keys of
 *   `gallery.paste` (none on a `phone`). On the phone a transparent layer makes its touch target 48 px.
 * - `labelled` is the empty collection's button: the same white `c-button` with the `ref-add` icon and the words «Додати зображення» in the empty state under
 *   its hint; the keys live in its tooltip. While a step stands beside it (`quiet`) it drops the fill, so the step is the one filled button.

 * One `<button>` with one tab stop and no context menu (ui-controls). A click, Enter or Space asks for the file dialog (`pick`; the
 * gallery opens it). While files are on their way (`busy`) the icon breathes (opacity only) or, labelled, the words read «Завантажую…»,
 * and so does the tooltip (the wait shows on the object, ui-controls). While the backend is lost (`offline`) it is grey and presses nothing, its tooltip says why.
 * The parent places it.
 */
defineProps<{
  /** Files are being uploaded. */
  busy: boolean;
  /** The screen is a phone: no keys in the tooltip. */
  phone: boolean;
  /** The empty state's button with words, not the square. */
  labelled?: boolean;
  /** Not filled: another button stands beside it as the one primary action (the empty project's step). */
  quiet?: boolean;
  /** The backend does not answer: the door stands grey, a press does nothing and the tooltip says why. */
  offline?: boolean;
}>();

const emit = defineEmits<{ pick: [] }>();

const button = ref<{ $el?: HTMLElement } | null>(null);
const target = computed(() => button.value?.$el ?? null);
</script>

<template>
  <c-button
    ref="button"
    class="c-gallery-add-door"
    :square="labelled !== true"
    :busy="busy"
    :quiet="quiet === true"
    :idle="offline === true"
    :aria-disabled="offline === true ? true : undefined"
    :aria-label="labelled === true ? undefined : t().addDoor.add"
    data-add-door
    @click="offline !== true && emit('pick')"
    @contextmenu.prevent
  >
    <c-icon
      class="c-gallery-add-door__icon"
      :class="{ 'c-gallery-add-door__icon_busy': busy && labelled !== true }"
      name="ref-add"
    />
    <template v-if="labelled === true">{{ busy ? t().addDoor.busy : t().addDoor.add }}</template>
    <c-tooltip
      :target="target"
      :text="offline === true ? w().common.backendLost : busy ? t().addDoor.busy : t().addDoor.add"
      :kbd="busy || phone || offline === true ? undefined : PASTE_KEYS"
    />
  </c-button>
</template>

<style lang="sass" scoped>
// the square is 40 px, a finger's target on the phone 48: a transparent layer around it takes the touches and moves nothing
.c-gallery-add-door.c-button_square
  +touch-layer(size(generate))

// the wait: the icon breathes by its opacity alone
.c-gallery-add-door__icon_busy
  +animate(c-icon-pulse, pulse, infinite)

// the empty state's button on the phone is a 48 px target, as the step's beside it
.c-gallery-add-door:not(.c-button_square)
  +phone(height, size(touch-target))
</style>
