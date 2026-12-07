<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { ref } from 'vue';

import { shortcutKeys, PHONE_QUERY, useMediaQuery } from '../../../../shared/lib/index.ts';
import { CButton, CKbd, CTooltip } from '../../../../shared/ui/index.ts';

/**
 * `<c-memory-foot :unload :needed @unload-all @load-needed />` — the window's foot, one 44 px row, pinned under the scrolling list. «Усе з памʼяті»
 * [Shift]+[L] (`unload`) is drawn only while something is in memory (a part held, loading or waiting): it takes every part out and leaves the engine
 * running, which its tooltip says; with a job holding a part it is refused and the reason is the tooltip («Усе з памʼяті | іде генерація»), on a box around the button,
 * because the disabled button has its pointer events off. While the engine stopped with frames waiting for parts a «Потрібне в памʼять» (`needed`) stands beside it,
 * which loads just the parts those frames need (`load-needed`); the buttons then size by their labels. Every button is a quiet text button (no fill, the fill on hover like the other text buttons)
 * with its label centred, and they share the row's width. With neither, the foot is not drawn. A label never wraps. The phone has no keys: no keycaps there, the buttons are
 * 44 px high. `hold` keeps the foot's room empty while no button shows (the phone's sheet, so its arrival lifts nothing). The parent runs the acts and owns the keys.
 */
defineProps<{
  /** «Усе з памʼяті»: the reason it cannot work («іде генерація», no backend; null while it can); null draws no button (nothing is in memory). */
  unload: { off: string | null } | null;
  /** The way out of an engine exit that left frames waiting: its refusal (no part has room, null while it can); null draws no button. */
  needed: { off: string | null } | null;
  /** Hold the foot's room while it has no button (a bottom sheet grows from its foot: the list above must not lift when the foot appears). */
  hold?: boolean;
}>();
const emit = defineEmits<{ 'unload-all': []; 'load-needed': [] }>();
const phone = useMediaQuery(PHONE_QUERY);
/** The boxes around the buttons: the hint of a disabled button stands on its box, because the disabled button has its pointer events off. */
const neededBox = ref<HTMLElement | null>(null);
const unloadBox = ref<HTMLElement | null>(null);
/** A hint is the button's name and what it says after it: the reason it cannot run («Усе з памʼяті | іде генерація»), or what it leaves (the engine). */
const hint = (name: string, then: string): string => `${name} | ${then}`;
</script>

<template>
  <footer
    v-if="unload !== null || needed !== null"
    class="c-memory-foot"
    :class="{ 'c-memory-foot_two': unload !== null && needed !== null }"
  >
    <span v-if="needed !== null" ref="neededBox" class="c-memory-foot__box">
      <c-tooltip
        v-if="needed.off !== null"
        :target="neededBox"
        :text="hint(w().common.neededToMemory, needed.off)"
      />
      <c-button
        class="c-memory-foot__button"
        :class="{ 'c-memory-foot__button_off': needed.off !== null }"
        quiet
        compact
        :disabled="needed.off !== null"
        data-testid="load-needed"
        @click="emit('load-needed')"
      >
        {{ w().common.neededToMemory }}
      </c-button>
    </span>
    <span v-if="unload !== null" ref="unloadBox" class="c-memory-foot__box">
      <c-tooltip
        :target="unloadBox"
        :text="hint(w().common.allFromMemory, unload.off ?? w().common.allFromMemoryKeeps)"
      />
      <c-button
        class="c-memory-foot__button"
        :class="{ 'c-memory-foot__button_off': unload.off !== null }"
        quiet
        compact
        :disabled="unload.off !== null"
        data-testid="unload-all"
        @click="emit('unload-all')"
      >
        {{ w().common.allFromMemory }}
        <c-kbd v-if="!phone" :keys="shortcutKeys('memory.unload-all')" />
      </c-button>
    </span>
  </footer>
  <footer v-else-if="hold" class="c-memory-foot__room" aria-hidden="true" />
</template>

<style lang="sass" scoped>
.c-memory-foot
  display: flex
  flex: none
  align-items: center
  gap: 0 space(2)
  min-height: size(touch-target)
  padding: 0 space(2)
  +hairline(top)

// the room a foot with no button holds: the foot's height, nothing drawn in it
.c-memory-foot__room
  flex: none
  height: size(touch-target)

// the buttons divide the row: each takes an equal share, its label centred; one line each, never wrapped inside. The box sizing is border-box
// so a button's padding is not added to its share
.c-memory-foot__box
  display: flex
  flex: 1 1 0
  min-width: 0
  box-sizing: border-box

.c-memory-foot__button
  flex: 1 1 auto
  white-space: nowrap
  padding: 0 space(2)
  // `min-height` as well: the button's own compact height (32) must never win over the finger's target, whichever style loads last
  +phone
    height: size(touch-target)
    min-height: size(touch-target)
    padding: 0 space(3)

// two buttons size by their labels, so the longest one is not cut; a 360 px phone has room for them only with the room between them taken in
.c-memory-foot_two
  .c-memory-foot__box
    flex: 1 1 auto
  +phone
    gap: 0
    padding: 0
    .c-memory-foot__button
      padding: 0 space(1)

// the disabled button has its pointer events off: the box under it hears the pointer and shows why
.c-memory-foot__button_off
  pointer-events: none
</style>
