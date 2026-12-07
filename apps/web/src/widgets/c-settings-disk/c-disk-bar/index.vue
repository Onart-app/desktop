<script setup lang="ts">
import { f, w } from '../../../shared/i18n/index.ts';

import { CButton, CIcon } from '../../../shared/ui/index.ts';

/**
 * `<c-disk-bar :count :bytes :busy @clear @delete />` — the bar at the foot of the list while rows are ticked: «Виділено 2 · 4,9GB», «Зняти» (unticks every row) and «Видалити» (deletes the ticked rows at once;
 * the toast offers «Скасувати», an engine build asks first). It sticks to the bottom of the section's body. Drawn only with a tick. The page places it.
 */
defineProps<{
  count: number;
  bytes: number;
  /** A delete runs: «Видалити» stays lit and takes no second press. */
  busy: boolean;
}>();
const emit = defineEmits<{ clear: []; delete: [] }>();
</script>

<template>
  <div v-if="count > 0" class="c-disk-bar" data-testid="disk-bar">
    <span class="c-disk-bar__text">{{
      w().web.widgets.cSettingsDisk.selected(count, f().gb(bytes))
    }}</span>
    <c-button compact quiet data-testid="disk-clear" @click="emit('clear')">{{
      w().web.widgets.cSettingsDisk.clear
    }}</c-button>
    <c-button compact quiet danger :busy="busy" data-testid="disk-delete" @click="emit('delete')">
      <c-icon name="trash" />{{ w().common.delete }}
    </c-button>
  </div>
</template>

<style lang="sass" scoped>
// the selection bar floats at the foot of the body on the raised surface, as the gallery's does
.c-disk-bar
  position: sticky
  bottom: 0
  z-index: 1
  display: flex
  align-items: center
  gap: space(3)
  min-height: size(float-bar-h)
  +float-bar
  +page-padding

// the text may take two lines on a narrow screen: the two buttons keep their words
.c-disk-bar__text
  flex: 1
  min-width: 0
  +text(value)
</style>
