<script setup lang="ts">
import { computed, ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import { CButton, CIcon, CTooltip } from '../../../shared/ui/index.ts';

/**
 * `<c-update-button :version :updating :percent />` — the top bar's «Оновити», drawn while a newer version stands: the white button with a soft glow (8 round it);
 * while the act runs (`updating`) the same button grey and without the glow, still enabled: a press opens the update window with the progress. It says «Оновлюю» and the
 * percent while one is known. At the bar's own control height; on the PC the `app-update` icon stands before the word; on the phone the icon alone, a square of that height,
 * its word the accessible name and no percent. It is the one filled button outside a popover's primary act: the bar's one call to act. `press` is its click.
 */
const props = defineProps<{
  /** The newer version (its tooltip names it). */
  version: string;
  /** The act runs. */
  updating: boolean;
  /** The fetch's percent in words, or null while none is known. */
  percent: string | null;
}>();
const emit = defineEmits<{ press: [] }>();

/** Why the phone's square stands on the bar's own gap beside plain icons (`rig gaps` skips a box that wears it). */
const PHONE_GAP_REASON =
  "the phone's update icon is one square on the bar's own gap: the bar's one call to act";
const phone = useMediaQuery(PHONE_QUERY);
const wrap = ref<HTMLElement | null>(null);
const word = computed(() =>
  props.updating ? w().web.widgets.cTopBar.updating : w().web.widgets.cSettingsUpdate.update,
);
const tip = computed(() =>
  props.updating
    ? w().web.widgets.cTopBar.updatingTip
    : w().web.widgets.cTopBar.updateTip(props.version),
);
const shown = computed(() => (props.updating && !phone.value ? props.percent : null));
</script>

<template>
  <span ref="wrap" class="c-update-button">
    <c-button
      compact
      :idle="updating"
      :square="phone"
      class="c-update-button__button"
      :class="{ 'c-update-button__button_phone': phone, 'c-update-button__button_glow': !updating }"
      :aria-label="phone ? word : undefined"
      :data-gap-free="phone ? PHONE_GAP_REASON : undefined"
      data-testid="top-bar-update"
      @click="emit('press')"
    >
      <c-icon name="app-update" />
      <template v-if="!phone">{{ word }}</template>
      <template v-if="shown !== null" #aside>{{ shown }}</template>
    </c-button>
    <c-tooltip :target="wrap" :text="tip" />
  </span>
</template>

<style lang="sass" scoped>
.c-update-button
  display: flex
  align-items: center

// 4 between the icon and the word, as inside any button of a line
.c-update-button__button
  gap: space(1)

  // a soft glow of the accent round the button while a newer version stands
  &_glow
    box-shadow: 0 0 space(2) accent()

  // the phone's square is the bar's control height wide too (the shared square is the primary button's 40, and its compact sides would eat the icon's room)
  &_phone
    width: size(icon-btn)
    padding: 0
</style>
