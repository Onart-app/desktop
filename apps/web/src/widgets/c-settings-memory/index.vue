<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { computed } from 'vue';

import { autoModeWord } from '../../entities/memory/index.ts';
import { useRemoteRights, useSettingsReadOnly } from '../../entities/settings/index.ts';
import {
  CPage,
  CPageRow,
  CSegmented,
  CSettingRow,
  CSettingsGate,
  CSwitch,
} from '../../shared/ui/index.ts';
import { autoRows, IDLE_CELLS, PLACE_OPTIONS, idleWord } from './memory-view.ts';
import CCapsPair from './c-caps-pair/index.vue';
import { useCaps } from './c-caps-pair/use-caps.ts';
import CIdlePair from './c-idle-pair/index.vue';
import CLayersCell from './c-layers-cell/index.vue';
import CPlaceChip from './c-place-chip/index.vue';
import { useMemory } from './use-memory.ts';

import type { MemoryPlacement } from '@onart/contracts';

/**
 * The auto-load and places part of the «Локальний рушій» section: two settings that depend on nothing of each other.
 * Three switch rows, one per type of model (images, the assistant, the extra models), each titled by what it switches and with a line
 * saying which models it means; a switch on means a job or a call loads the parts it needs by itself, off the default. Under them one
 * row between hairlines: a chip per part of the panel's chosen model and the assistant (never a row per installed model) at the left (`c-place-chip`: the role's icon and the place's; a press opens
 * its menu «Авто», VRAM, RAM, a text encoder that may compute on the processor adds «Процесор», the assistant says «Відеокарта» and
 * «Процесор»), one segmented «Авто | VRAM | RAM» at the right that sets all of them (none is lit while the parts differ). The places are only
 * a setting, nothing loads, and they never wait for a switch. The assistant's chip also offers «Частково» (while its model's header gives a layer count): the chip then reads it, and one slider, «Шарів у відеокарті» («12 з 32», 0 to the count), stands under the row while it is picked. Under them the two idle times as `c-idle-cell`s (`c-idle-pair`): «У RAM після простою» and
 * «Вивантажити після простою», each one slider on 1 to 60 minutes ending in «Ніколи» (a click types any number of minutes), bounded by the other cell. Every pick is one `settings.set`; a
 * refusal puts the value back with «Не збережено». The form follows the device and its right «Налаштування»: another device reads the
 * same values as facts and changes nothing until the right is on. It is a row of the section's `c-page` (a page item: the page draws the hairline above it) and holds a `c-page` of its own, whose rows, cells and blocks
 * take the insets and the hairlines from the layer; it draws no title of its own.
 */
const t = () => w().web.widgets.cSettingsMemory;
defineOptions({ pageItem: true });
const memory = useMemory();
const caps = useCaps();
const readOnly = useSettingsReadOnly();
const { onPc } = useRemoteRights();
/** The idle sliders stand in the ceilings' grid (the ceilings in the left column, the idle times in the right) while both are editable here. */
const joined = computed(() => !readOnly.value && onPc && caps.cells.value.length > 0);
/** The assistant's layers while its place is «Частково»: the slider is drawn only then. */
const partial = computed(
  () => memory.places.chips.value.find((chip) => chip.place === 'partial')?.layers,
);
</script>

<template>
  <c-settings-gate
    :pending="memory.settings.isPending.value"
    :failed="memory.settings.isError.value"
  >
    <c-page data-testid="settings-memory">
      <c-page-row v-for="row in autoRows()" :key="row.type" :cells="1">
        <c-setting-row
          :title="row.title"
          :description="row.description"
          :value="readOnly ? autoModeWord(memory.isAuto(row.type)) : undefined"
          :data-testid="`memory-auto-${row.type}`"
        >
          <c-switch
            :label="row.title"
            :model-value="memory.isAuto(row.type)"
            :data-testid="`memory-auto-${row.type}-switch`"
            @update:model-value="(value) => void memory.pickAuto(row.type, value)"
          />
        </c-setting-row>
      </c-page-row>
      <c-page-row
        v-if="memory.places.chips.value.length > 0"
        class="c-settings-memory__places"
        data-testid="memory-places"
        data-row-free="the chips (32 px) wrap over lines and the segmented control (36 px) stands on the first one, both at the top"
      >
        <div class="c-settings-memory__chips">
          <c-place-chip
            v-for="chip in memory.places.chips.value"
            :key="chip.key"
            :icon="chip.icon"
            :place="chip.place"
            :saying="chip.saying"
            :entries="chip.entries"
            :tip="chip.tip"
            :pressable="!readOnly"
            :data-testid="`memory-place-${chip.key}`"
            @pick="(place) => void memory.places.pickPlace(chip, place)"
          />
        </div>
        <c-segmented
          v-if="!readOnly"
          class="c-settings-memory__all"
          :label="t().whereToLoad"
          :options="PLACE_OPTIONS"
          :model-value="memory.places.shared.value"
          data-testid="memory-places-all"
          @update:model-value="(value) => void memory.places.pickAll(value as MemoryPlacement)"
        />
      </c-page-row>
      <template v-if="partial?.set !== undefined">
        <c-page-row v-if="!readOnly">
          <c-layers-cell
            :count="partial.count"
            :layers="partial.set"
            data-testid="memory-layers"
            @pick="(layers) => void memory.places.pickLayers(layers)"
          />
        </c-page-row>
        <c-page-row v-else :cells="1">
          <c-setting-row
            :title="t().layers"
            :value="t().layersFact(partial.set, partial.count)"
            data-testid="memory-layers"
          />
        </c-page-row>
      </template>
      <c-caps-pair v-if="joined" :caps="caps"><c-idle-pair :memory="memory" /></c-caps-pair>
      <c-page-row v-else-if="!readOnly" :cells="2">
        <c-idle-pair :memory="memory" />
      </c-page-row>
      <c-page-row v-else :cells="1">
        <c-setting-row
          :title="IDLE_CELLS.toRam"
          :value="idleWord(memory.idle.toRam())"
          data-testid="memory-idle-to-ram"
        />
        <c-setting-row
          :title="IDLE_CELLS.out"
          :value="idleWord(memory.idle.out())"
          data-testid="memory-idle-out"
        />
      </c-page-row>
      <c-caps-pair v-if="!joined && caps.cells.value.length > 0" :caps="caps" />
    </c-page>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
// the places of the chosen model's parts: the chips on the left, the segmented at the right end, free room between; on a narrow window the chips wrap
// inside their own group and the segmented stays on the first line
.c-settings-memory__places
  display: flex
  align-items: flex-start
  gap: space(2)

.c-settings-memory__chips
  display: flex
  flex-wrap: wrap
  flex: 1 1 0
  min-width: 0
  align-items: center
  gap: space(1)

.c-settings-memory__all
  flex: none
</style>
