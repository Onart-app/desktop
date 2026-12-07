<script setup lang="ts">
import { computed, ref } from 'vue';

import { useNewerVersion, useUpdateInstalling } from '../../../entities/update/index.ts';
import { useOpenUpdate } from '../../../features/settings-nav/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import { CButton, CIcon, CTooltip } from '../../../shared/ui/index.ts';

/**
 * The top bar's «Оновити»: drawn only while a newer version of the app stands (`update.status`), a white button with a soft glow and the shared button's corners, at the bar's own
 * control height. On the PC the `app-update` icon stands before the word; on the phone the icon alone, a square of that height, its word the accessible name.
 * The tooltip names the version; a press opens «Застосунок» at the «Оновлення» row with the version's notes. Where it stands and how it is spaced is the bar's.
 * It is the one filled button outside a popover's primary act: the bar's one call to act.
 */
/** Why the phone's white square stands on the bar's own gap beside plain icons (`rig gaps` skips a box that wears it). */
const PHONE_GAP_REASON =
  "the phone's update icon is one white square on the bar's own gap: the bar's one call to act";
const version = useNewerVersion();
const openUpdate = useOpenUpdate();
const phone = useMediaQuery(PHONE_QUERY);
// the one flag of a running update: while it stands the button is refused and its tooltip says why
const installing = useUpdateInstalling();
const wrap = ref<HTMLElement | null>(null);
const word = computed(() => w().web.widgets.cSettingsUpdate.update);
const tip = computed(() => {
  if (installing.value) {
    return w().web.widgets.cSettingsUpdate.installing;
  }
  return version.value === null ? '' : w().web.widgets.cTopBar.updateTip(version.value);
});
</script>

<template>
  <span v-if="version !== null" ref="wrap" class="c-update-status">
    <c-button
      compact
      :disabled="installing"
      :square="phone"
      class="c-update-status__button"
      :class="{ 'c-update-status__button_phone': phone }"
      :aria-label="phone ? word : undefined"
      :data-gap-free="phone ? PHONE_GAP_REASON : undefined"
      data-testid="top-bar-update"
      @click="() => void openUpdate()"
    >
      <c-icon name="app-update" />
      <template v-if="!phone">{{ word }}</template>
    </c-button>
    <c-tooltip :target="wrap" :text="tip" />
  </span>
</template>

<style lang="sass" scoped>
.c-update-status
  display: flex
  align-items: center

// a soft glow of the accent round the button; 4 between the icon and the word, as inside any button of a line
.c-update-status__button
  box-shadow: 0 0 space(3) accent()
  gap: space(1)

  // the phone's square is the bar's control height wide too (the shared square is the primary button's 40, and its compact sides would eat the icon's room)
  &_phone
    width: size(icon-btn)
    padding: 0
</style>
