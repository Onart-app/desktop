<script setup lang="ts">
import { useEngineState, useFrameStore } from '../../../entities/frame/index.ts';
import { failedWordOf, useMemoryReadingStore } from '../../../entities/memory/index.ts';
import CGalleryPending from '../c-gallery-pending/index.vue';
import CGalleryTile from '../c-gallery-tile/index.vue';

import type { RowBlock } from '../layout.ts';
import type { FrameEntry, GalleryEntry, PendingEntry } from '../sections.ts';
import type { FrameId } from '@onart/contracts';

/**
 * `<c-gallery-row :block :ratio :tab-key :touch :crowd :paused :trash :can-purge />` — one row of the gallery: its
 * tiles at the places the layout gave them (a tile for each frame, a pending tile for each request; the work on a card's next version
 * is drawn on the card's own tile).
 * Whether a tile is selected is read from the frame store; everything a tile does goes up with the
 * frame (or the job, for a pending tile) it is about; a menu request carries `byTouch` (a finger or pen asked), so
 * the menu lights no row. The parent places the row (its top and height).
 */
withDefaults(
  defineProps<{
    block: RowBlock<GalleryEntry>;
    /** Device pixels per CSS pixel, to pick the preview sizes. */
    ratio: number;
    /** The key of the one tile that takes Tab. */
    tabKey: string | null;
    touch: boolean;
    crowd: boolean;
    /** The studio's queue is paused: the pending tiles hold still. */
    paused: boolean;
    /** The trash view: the tiles have no vote buttons and put back or delete instead. */
    trash?: boolean;
    /** This device may delete frames for good. */
    canPurge?: boolean;
    /** The project's folder is gone: a tile whose picture does not load draws the lost mark (`project-lost`). */
    lost?: boolean;
    /** The frames the pointer carries: their tiles dim. */
    carried?: ReadonlySet<FrameId>;
    /** The key of the tile a carried frame rests on, waiting for the reorder to start: it wears a quiet ring. */
    holding?: string | null;
  }>(),
  { trash: false, canPurge: false, lost: false, carried: () => new Set(), holding: null },
);

interface RowEmits {
  pick: [entry: FrameEntry, event: MouseEvent];
  tap: [entry: FrameEntry];
  hold: [entry: FrameEntry];
  open: [entry: FrameEntry];
  like: [entry: FrameEntry];
  dislike: [entry: FrameEntry];
  favorite: [entry: FrameEntry];
  comment: [entry: FrameEntry];
  params: [entry: FrameEntry];
  restore: [entry: FrameEntry];
  purge: [entry: FrameEntry];
  menu: [entry: FrameEntry, point: { x: number; y: number }, byTouch: boolean];
  hover: [entry: FrameEntry, over: boolean];
  carry: [entry: FrameEntry, event: PointerEvent];
  cancel: [entry: PendingEntry];
  skip: [entry: PendingEntry];
  'open-card': [entry: PendingEntry];
  'pending-menu': [entry: PendingEntry, point: { x: number; y: number }, byTouch: boolean];
  'pending-hover': [entry: PendingEntry, over: boolean];
}
const emit = defineEmits<RowEmits>();

/** The tile's events the row passes up unchanged, under the same names. */
const RELAYED_EVENTS = [
  'pick',
  'tap',
  'hold',
  'open',
  'like',
  'dislike',
  'favorite',
  'comment',
  'params',
  'restore',
  'purge',
  'menu',
  'hover',
  'carry',
  'cancel',
  'skip',
] as const satisfies readonly (keyof RowEmits)[];

const relay = emit as (name: (typeof RELAYED_EVENTS)[number], ...args: unknown[]) => void;
const tileRelay = Object.fromEntries(
  RELAYED_EVENTS.map((name) => [name, (...args: unknown[]) => relay(name, ...args)]),
);

const store = useFrameStore();
// read once per row, not once per pending tile: a tile answers «модель завантажується» from it
const engineState = useEngineState();
// the memory the pill reads (fed by the pill and patched by every `memory.changed`): a job that waits for a part whose load failed
// says the window's word for it
const memory = useMemoryReadingStore();
</script>

<template>
  <div class="c-gallery-row">
    <template v-for="place in block.tiles" :key="place.key">
      <c-gallery-pending
        v-if="place.item.kind === 'pending'"
        class="c-gallery-row__tile"
        :style="{ '--tile-l': `${place.left}px`, '--tile-w': `${place.width}px` }"
        :entry="place.item"
        :paused="paused"
        :touch="touch"
        :engine-state="engineState"
        :failure="failedWordOf(memory.reading, place.item.waitsFor)"
        @cancel="(entry) => emit('cancel', entry)"
        @skip="(entry) => emit('skip', entry)"
        @open="(entry) => emit('open-card', entry)"
        @menu="(entry, point, byTouch) => emit('pending-menu', entry, point, byTouch)"
        @hover="(entry, over) => emit('pending-hover', entry, over)"
      />
      <c-gallery-tile
        v-else
        class="c-gallery-row__tile"
        :style="{ '--tile-l': `${place.left}px`, '--tile-w': `${place.width}px` }"
        :entry="place.item"
        :width="place.width"
        :height="block.height"
        :ratio="ratio"
        :selected="store.selectedSet.has(place.item.id)"
        :tab-stop="tabKey === place.key"
        :touch="touch"
        :crowd="crowd"
        :trash="trash"
        :can-purge="canPurge"
        :lost="lost"
        :carried="carried.has(place.item.id)"
        :holding="holding === place.key"
        :paused="paused"
        :engine-state="engineState"
        :failure="failedWordOf(memory.reading, place.item.work?.waitsFor)"
        v-on="tileRelay"
      />
    </template>
  </div>
</template>

<style lang="sass" scoped>
// the tiles hang from the row by their left edge, at the full height of the row
.c-gallery-row__tile
  position: absolute
  top: 0
  left: var(--tile-l)
  width: var(--tile-w)
  height: 100%
</style>
