<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import {
  agedRow,
  clockOf,
  dimRow,
  enginePanelOf,
  fitRow,
  footOf,
  groupsOf,
  idleNoteOf,
  languagePanelOf,
  measuresOf,
  memoryShare,
  namesOf,
  ringLinesOf,
  rowOf,
  tipOf,
  unitsOf,
  useLoadNeeded,
  useMemoryActions,
} from '../../../../entities/memory/index.ts';
import {
  llamaLineOf,
  useEnvironment,
  versionMarkOf,
} from '../../../../entities/environment/index.ts';
import { useRemoteRights } from '../../../../entities/settings/index.ts';
import { usePanelMemory } from '../../../../features/compose/index.ts';
import { useSettingsNav } from '../../../../features/settings-nav/index.ts';
import { useBackendLost } from '../../../../shared/api/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../../shared/lib/index.ts';
import { CDivider, CPopover } from '../../../../shared/ui/index.ts';
import { POPOVER_WIDTH } from '../../queue-keys.ts';
import CMemoryEngines from '../c-memory-engines/index.vue';
import CMemoryFoot from '../c-memory-foot/index.vue';
import CMemoryGroup from '../c-memory-group/index.vue';
import CMemoryLoad from '../c-memory-load/index.vue';
import { memoryPopoverKey } from '../memory-keys.ts';

import type { MemoryButton, PartRow, PlaceButton } from '../../../../entities/memory/index.ts';
import type { GroupItem } from '../c-memory-group/index.vue';
import type { LoadType, RoomHolder } from '@onart/contracts';

/**
 * `<c-memory-popover v-model:open :anchor />` — the memory window:
 * over `c-popover` (a bottom sheet on the phone, the same content), mounted only while open. The top: the PC's halves RAM | VRAM
 * (`c-memory-load`: the icon and RAM / VRAM of total at the left; at the right a ring of shares, Onart's models against the other programs,
 * with the load inside (the processor's, the card's); a stroked warning triangle after the VRAM total (the card's read is the one that goes stale), its tooltip «дані застаріли | 14:03», when
 * the probe is old). Then, under a hairline, the group «Рушії» (`c-memory-engines`: the groups' head with no switch, over two rows of the engine's block, `c-memory-engine`): «Дифузія» with «ComfyUI 0.40.0» on its second line and one play / stop button on the controls' fill with a larger white glyph, none off the PC (the alert after an
 * exit with frames waiting, the backend's loss and the frames' count are that row's own line and tooltip; the way out of that exit is the foot's third button), and «Мова» with «llama.cpp b12327» and no button; each row's version wears its update or latest mark and each has the gear that opens «Локальний рушій» (its group «Автоматично завантажувати» is in it); under a hairline the three groups of the types, «Моделі зображень», «Асистент», «Додаткові моделі» (`c-memory-group`
 * with its rows `c-memory-part`; each head carries its type's «Авто» / «Вручну» chip, a button on the PC). Every block is one shape (`c-memory-block`) and the sections are the same in every state, so the
 * window changes its size only when the set of parts does, never with a fact: the other programs' names and who holds the VRAM are the rings' tooltips. The parts of one model and role are one row (`unitsOf`). Each row has two buttons: the place menu (`c-memory-place`) and the memory act («У памʼять», «З памʼяті», × while the load runs); a part on the CPU has one place, shown refused. The list scrolls; the foot
 * (`c-memory-foot`: «Усе з памʼяті», drawn only while something is in memory and disabled with its reason when it cannot work) is pinned under it. Every act goes through
 * `entities/memory` (`useMemoryActions`); the window only asks. The window takes the focus and reads its own keys
 * (`memoryPopoverKey`): [G] closes, [Shift]+[L] unloads all, the arrows, [Home] and [End] walk the heads and rows, [Enter] presses
 * the focused row's memory button.
 */
const open = defineModel<boolean>('open', { default: false });
defineProps<{ anchor: HTMLElement | null }>();

const phone = useMediaQuery(PHONE_QUERY);
const memory = usePanelMemory();
const actions = useMemoryActions();
// the foot's «Потрібне в памʼять» loads what the waiting jobs need, not the whole chosen set
const { loadNeeded } = useLoadNeeded();
const settings = useSettingsNav();

const current = computed(() => memory.data.value);
const measures = computed(() => measuresOf(phone.value));
/** The measures as custom properties of the window: the rows and heads read them (a stylesheet takes tokens only). */
const rowHeight = computed(() => `${String(measures.value.rowPx)}px`);
const headHeight = computed(() => `${String(measures.value.headPx)}px`);
/** The backend does not answer: the older reading stays, dimmed. */
const lost = useBackendLost();
/** The probe's reading is old: the GPU or the engine did not answer. */
const stale = computed(() => !lost.value && current.value?.fresh === false);

const rights = useRemoteRights();

/** The chip flips the switch on this PC, and on another device while its right «Налаштування» is on; otherwise it is a fact. The right follows the device, never the window's width. */
const canFlip = computed(() => rights.door('settings').open);

/** A place is stored in the settings: another device sees the facts and the memory acts, with no place button, until its right «Налаштування» is on. */
const withPlace = (row: PartRow): PartRow =>
  canFlip.value ? row : { ...row, action: { ...row.action, place: null } };

const groups = computed(() => {
  const status = current.value;
  if (status === undefined) {
    return [];
  }
  const dim = (row: PartRow): PartRow =>
    lost.value ? dimRow(row) : stale.value ? agedRow(row) : row;
  // a head with no rows is the switch's only home: a device that cannot flip it has nothing to show there
  return groupsOf(status)
    .filter((group) => canFlip.value || group.parts.length > 0)
    .map((group) => {
      // the parts of one model and role are one row (a model with two diffusion files reads as one, not as a double load)
      const units = unitsOf(group.parts);
      const names = namesOf(
        units.map((unit) => unit.part),
        status.parts,
      );
      return {
        id: group.id,
        type: group.type,
        title: group.title,
        mode: status.autoLoad[group.type],
        items: units.map<GroupItem>(({ part, keys }) => {
          const row = dim(withPlace(rowOf(part, Date.now(), names.get(part.key), keys)));
          const shown = fitRow(row, measures.value.lineChars);
          // the group's idle deadline is a line of the tooltip of the row it speaks of
          const idle = idleNoteOf(part);
          const tip = tipOf(part, row, status.transitions, shown);
          return { row: shown, tip: idle === null ? tip : [tip, idle].join('\n') };
        }),
      };
    });
});
const foot = computed(() =>
  current.value === undefined ? null : footOf(current.value, lost.value),
);
/** The installed ComfyUI's version, as the environment says it (an install that failed after a good one keeps it); null while none is known. */
const environment = useEnvironment();
const engineVersion = computed(() => {
  const status = environment.data.value;
  return status !== undefined && 'version' in status ? (status.version ?? null) : null;
});
/** The mark by that version: the update or latest mark «Локальний рушій» draws, with no act here. */
const engineMark = computed(() => {
  const status = environment.data.value;
  return status === undefined ? null : versionMarkOf(status);
});
/** The phone's sheet grows from its foot: while any model row is listed the foot's room is held, so «Усе з памʼяті» appearing lifts no row. */
const holdFoot = computed(
  () => phone.value && groups.value.some((group) => group.items.length > 0),
);
/** The engine's panel: the engine and its version and the one button; the status's reason for no engine refuses a start that cannot run. */
const engine = computed(() =>
  current.value === undefined
    ? null
    : enginePanelOf(current.value, {
        pc: rights.onPc,
        door: rights.onPc ? undefined : rights.door('engine'),
        lost: lost.value,
        calling: actions.engineCalling.value,
        version: engineVersion.value,
        mark: engineMark.value,
      }),
);

/** The language engine's row: llama.cpp's build and mark as `llamaView` gives them, the gear alone (no start or stop). */
const language = computed(() =>
  languagePanelOf(llamaLineOf(environment.data.value?.llama), { lost: lost.value }),
);

/** The way out of an engine exit that left frames waiting, for the foot: null without an exit. */
const needed = computed(() => (engine.value?.link == null ? null : { off: engine.value.linkOff }));

/** The panel's button: play starts the engine, stop stops it, whoever started it; a refusal is a toast. */
function engineAct(): void {
  const button = engine.value?.button;
  if (button !== undefined && button !== null && button.reason === null) {
    void actions.engine(button.act);
  }
}

/**
 * A ring's shares and its tooltip: what Onart holds (the studio's own processes in RAM, its parts in VRAM; `modelsMb`, the models' share of the RAM figure, is told inside)
 * and what the other programs hold, by the holders the status names. The shares are the entity's (`memoryShare`); the others' figure in the tooltip is
 * the status's own (`othersMb`) where it reports one, else the share's.
 */
function ringOf(
  memory: { totalMb: number; freeMb: number },
  onartMb: number,
  holders?: readonly RoomHolder[],
  inside?: { modelsMb?: number; noProgramMb?: number },
  othersMb?: number,
) {
  const share = memoryShare(memory, onartMb);
  if (share === null) {
    return undefined;
  }
  return {
    ours: share.oursPercent / 100,
    others: share.othersPercent / 100,
    lines: ringLinesOf(share.oursMb, othersMb ?? share.othersMb, holders, inside),
  };
}
/**
 * RAM's ring: what the studio's own processes hold (`ram.onartMb`) against the rest of the used memory, the programs named by `ram.holders`; the
 * models' share is told inside Onart's figure while the figure comes from the process table.
 */
const ramRing = computed(() => {
  const ram = current.value?.ram;
  if (ram === null || ram === undefined) {
    return undefined;
  }
  return ringOf(ram, ram.onartMb, ram.holders, {
    modelsMb: ram.oursFrom === 'processes' ? ram.modelsMb : 0,
    noProgramMb: ram.unclaimedMb,
  });
});
/** VRAM's ring: `gpu.onartMb` against `gpu.othersMb`, the holders named in its tooltip. */
const vramRing = computed(() => {
  const gpu = current.value?.gpu;
  return gpu === null || gpu === undefined
    ? undefined
    : ringOf(gpu, gpu.onartMb, gpu.holders, undefined, gpu.othersMb);
});
/** «дані застаріли | 14:03»: the stale mark's tooltip in the VRAM half: the time of the last fresh reading, whose figures the halves keep (the status's own `at` is now). */
const staleLine = computed(() =>
  stale.value && current.value !== undefined
    ? w().web.widgets.cTopBar.memory.stale(
        clockOf(memory.figures.value.freshAt ?? current.value.at),
      )
    : null,
);

/** The part keys of a row's acts as targets, one per part: a model with two files loads, unloads or stops as one. */
const targetsOf = (row: PartRow) => row.keys.map((key) => ({ part: key }));

/**
 * A row's memory button: «У памʼять» is `memory.load` of every part of the row at its stored place, «З памʼяті» `memory.unload`
 * of them, × stops the load of each.
 */
function rowAct(row: PartRow, act: MemoryButton['act']): void {
  if (act === 'cancel') {
    for (const key of row.keys) {
      void actions.cancel(key);
    }
  } else if (act === 'unload') {
    void actions.unload(targetsOf(row));
  } else {
    void actions.load(targetsOf(row));
  }
}

/** A stale helper's restart: it unloads and loads again, so it starts with the settings it has now. */
function rowRestart(): void {
  const llm = [{ llm: true as const }];
  void actions.unload(llm).then(() => actions.load(llm));
}

/**
 * A pick in a row's place menu: «Авто», «VRAM» or «RAM» is stored for every part of the row (on the PC; the group's
 * switch is another setting and stays), and a part the row holds moves there now; a row out of memory loads nothing.
 */
function rowPlace(row: PartRow, to: PlaceButton['chosen']): void {
  const parts = current.value?.parts.filter((one) => row.keys.includes(one.key)) ?? [];
  void actions.place(parts, to, canFlip.value);
}

/** A group chip's press: the other mode of its type, the same `settings.set` as the settings' switch. */
function flipMode(type: LoadType, mode: boolean, title: string): void {
  void actions.setAutoLoad(type, !mode, title);
}

/** «Усе з памʼяті» (the foot, [Shift]+[L]): takes every part out and leaves the engine running. A refused or hidden button does nothing. */
function unloadEverything(): void {
  if (foot.value?.unloadAll?.disabled === null) {
    void actions.unload('all');
  }
}

/** The gear of the list head: the window closes and settings open on «Локальний рушій» (its group «Автоматично завантажувати» is in it). */
function openSettings(): void {
  open.value = false;
  settings.open('other', 'engine');
}

/** A failed row's link: the window closes and settings open on the part that holds the cause («Моделі зображень» / «Асистент»). */
function openSettingsAt(section: 'models' | 'llm'): void {
  open.value = false;
  settings.open('other', section);
}

const scroller = ref<HTMLElement | null>(null);
const popover = ref<{ dismiss: () => void } | null>(null);

/** Moves the focus along the group heads and rows (`data-memory-row`): by one, or to the first or the last. */
function walk(asked: 'prev' | 'next' | 'first' | 'last'): void {
  const stops = [...(scroller.value?.querySelectorAll<HTMLElement>('[data-memory-row]') ?? [])];
  const here = stops.findIndex((stop) => stop === document.activeElement);
  const target =
    asked === 'first'
      ? 0
      : asked === 'last'
        ? stops.length - 1
        : asked === 'next'
          ? Math.min(stops.length - 1, here + 1)
          : Math.max(0, here - 1);
  stops[target]?.focus({ preventScroll: false });
  stops[target]?.scrollIntoView?.({ block: 'nearest' });
}

/** [Enter] on a focused head or row presses its trailing action (a disabled one does nothing). */
function pressFocused(): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused.matches('[data-memory-row]')) {
    focused.querySelector<HTMLElement>('[data-memory-action]:not(:disabled)')?.click();
  }
}

/** The window's own keys: [G] closes it, [L] loads, [Shift]+[L] unloads everything, the arrows walk, [Enter] acts. */
function onKeydown(event: KeyboardEvent): void {
  const asked = memoryPopoverKey(event, event.target instanceof Element ? event.target : null);
  if (asked === null) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (asked === 'close') {
    popover.value?.dismiss();
  } else if (asked === 'unload') {
    unloadEverything();
  } else if (asked === 'act') {
    pressFocused();
  } else {
    walk(asked);
  }
}
</script>

<template>
  <c-popover
    ref="popover"
    v-model:open="open"
    :anchor="anchor"
    :label="w().web.entities.memory.offer.window"
    :width="POPOVER_WIDTH"
  >
    <div
      class="c-memory-popover"
      tabindex="-1"
      data-popover-initial
      data-testid="memory-popover"
      :style="{ '--memory-row-h': rowHeight, '--memory-head-h': headHeight }"
      @keydown="onKeydown"
    >
      <div class="c-memory-popover__body">
        <div ref="scroller" class="c-memory-popover__scroll" data-testid="memory-scroll">
          <div class="c-memory-popover__top">
            <c-memory-load
              class="c-memory-popover__half c-memory-popover__half_start"
              icon="memory-stick"
              label="RAM"
              data-testid="half-cpu"
              :load="current?.cpuLoadPct"
              :memory="current?.ram"
              :ring="ramRing"
            />
            <c-memory-load
              class="c-memory-popover__half c-memory-popover__half_end"
              icon="gpu"
              label="VRAM"
              data-testid="half-gpu"
              :load="current?.gpu?.utilizationPct"
              :memory="current?.gpu"
              :ring="vramRing"
              :stale="staleLine"
            />
          </div>
          <c-divider class="c-memory-popover__rule" />
          <c-memory-engines
            v-if="engine !== null"
            :diffusion="engine"
            :language="language"
            @act="engineAct"
            @settings="openSettings"
          />
          <c-divider class="c-memory-popover__rule" />
          <div class="c-memory-popover__groups">
            <c-memory-group
              v-for="group in groups"
              :key="group.id"
              :title="group.title"
              :mode="group.mode"
              :can-flip="canFlip"
              :items="group.items"
              @flip="flipMode(group.type, group.mode, group.title)"
              @row-act="rowAct"
              @row-restart="rowRestart"
              @row-place="rowPlace"
              @row-link="openSettingsAt"
            />
          </div>
        </div>
      </div>
      <c-memory-foot
        v-if="foot !== null"
        :unload="foot.unloadAll === null ? null : { off: foot.unloadAll.disabled }"
        :needed="needed"
        :hold="holdFoot"
        @load-needed="loadNeeded"
        @unload-all="unloadEverything"
      />
    </div>
  </c-popover>
</template>

<style lang="sass" scoped>
// the window: the list scrolls, the foot stays under it (the phone's sheet pins it the same way)
.c-memory-popover
  display: flex
  flex: 1 1 auto
  flex-direction: column
  min-height: 0
  overflow: hidden
  font-variant-numeric: tabular-nums
  &:focus-visible
    outline: none

.c-memory-popover__scroll
  display: flex
  flex: 1 1 auto
  flex-direction: column
  min-height: 0
  overflow-y: auto
  padding: space(2)
  +custom-scroll

// CPU | GPU: two equal halves (`minmax(0, 1fr)`, the same padding each side of the hairline) so the bars are the same length
.c-memory-popover__top
  display: grid
  grid-template-columns: repeat(2, minmax(0, 1fr))
  padding: space(2) 0 0

.c-memory-popover__half_start
  padding: 0 space(3) 0 space(2)
  +phone
    padding-right: space(2)

// the vertical hairline: the right half's left edge, the full height of the row
.c-memory-popover__half_end
  padding: 0 space(2) 0 space(3)
  +hairline(left)
  +phone
    padding-left: space(2)

.c-memory-popover__rule
  margin: space(3) 0

// the scroller is a column that can be shorter than its content (the phone's sheet): nothing in it shrinks, or the hairlines and the
// engine's block would fall to 0 and to the height of their text
.c-memory-popover__rule,
.c-memory-popover__groups
  flex: none

.c-memory-popover__body
  display: flex
  flex: 1 1 auto
  flex-direction: column
  min-height: 0

.c-memory-popover__groups
  display: flex
  flex-direction: column
</style>
