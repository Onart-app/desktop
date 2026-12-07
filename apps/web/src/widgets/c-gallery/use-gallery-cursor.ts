import { computed, ref, watch } from 'vue';

import { heirAfterRemoval, useFrameStore } from '../../entities/frame/index.ts';
import { findTile, neighbour } from './layout.ts';
import { frameCards, frameOrder } from './sections.ts';

import type { FrameId } from '@onart/contracts';
import type { Ref } from 'vue';
import type { Arrow } from '../../shared/lib/index.ts';
import type { Flow, TileSpot } from './layout.ts';
import type { FrameEntry, GalleryEntry, GallerySection } from './sections.ts';

/** The most pending tiles one arrow key steps over. */
const MAX_HOPS = 200;

/**
 * Selects `entry` after an arrow key: alone, or with `extend` (Shift) the run from the selection's anchor to
 * it, like a Shift+click. With nothing selected yet the run starts at the cursor's frame (`from`).
 */
function selectByArrow(
  store: ReturnType<typeof useFrameStore>,
  entry: FrameEntry,
  extend: boolean,
  from: GalleryEntry | undefined,
): void {
  if (!extend) {
    store.select([entry.id]);
    return;
  }
  if (store.selected.length === 0 && from?.kind === 'frame') {
    store.select([from.id]);
  }
  store.click(entry.id, { toggle: false, range: true });
}

/** What `useGalleryCursor` needs from the gallery. */
export interface GalleryCursorDeps {
  /** What the gallery draws now. */
  sections: Readonly<Ref<readonly GallerySection[]>>;
  flow: Readonly<Ref<Flow<GalleryEntry, unknown, unknown>>>;
  /** Scrolls the row of a tile into view and, unless `focus` is false, focuses it (`useGalleryFlow`). */
  reveal: (spot: TileSpot<GalleryEntry>, focus?: boolean) => void;
  /** The row and box of the first finished frame that `wanted` picks. */
  spotWhere: (wanted: (entry: FrameEntry) => boolean) => TileSpot<GalleryEntry> | undefined;
  /** A finger drives the gallery: no ring is left on a tile that was not touched. */
  touch: Readonly<Ref<boolean>>;
}

/**
 * The gallery's cursor: the tile the arrow keys start from and Tab stops on, kept beside the selection (which lives in the frame
 * store, where the parameters panel and the viewer read it). It also tells the store which frames the gallery shows, in which order.
 * Call it in `setup`.
 */
export function useGalleryCursor(deps: GalleryCursorDeps) {
  const { sections, flow, reveal, spotWhere, touch } = deps;
  const store = useFrameStore();
  const cursorKey = ref<string | null>(null);
  const firstFrameKey = computed(
    () =>
      sections.value.flatMap((section) => section.entries).find((entry) => entry.kind === 'frame')
        ?.key ?? null,
  );

  watch(
    sections,
    (shown) => {
      store.setOrder(frameOrder(shown), frameCards(shown));
      if (
        cursorKey.value !== null &&
        !shown.some((section) => section.entries.some((entry) => entry.key === cursorKey.value))
      ) {
        cursorKey.value = null;
      }
    },
    { immediate: true },
  );

  /** The tile that takes Tab: the cursor's, else the first frame. */
  const tabKey = computed(() => cursorKey.value ?? firstFrameKey.value);

  /** Where to start from when an arrow key is pressed: the cursor's tile, or the first frame when there is no cursor yet. */
  function arrowStart(): TileSpot<GalleryEntry> | undefined {
    const key = cursorKey.value ?? firstFrameKey.value;
    return key === null ? undefined : findTile(flow.value, key);
  }

  /** The frame tile an arrow key leads to from the cursor (pending tiles are not frames and are stepped over). */
  function arrowTarget(direction: Arrow): TileSpot<GalleryEntry> | undefined {
    let spot = arrowStart();
    if (cursorKey.value === null) {
      return spot;
    }
    for (let hops = 0; spot !== undefined && hops < MAX_HOPS; hops += 1) {
      spot = neighbour(flow.value, spot.place.key, direction);
      if (spot?.place.item.kind !== 'pending') {
        break;
      }
    }
    return spot;
  }

  /** Moves the cursor to the frame an arrow key leads to, selects it (see `selectByArrow`), scrolls it into view and focuses it. */
  function moveCursor(direction: Arrow, extend: boolean): void {
    const from = cursorKey.value === null ? undefined : arrowStart()?.place.item;
    const spot = arrowTarget(direction);
    const entry = spot?.place.item;
    if (spot === undefined || entry?.kind !== 'frame') {
      return;
    }
    cursorKey.value = spot.place.key;
    selectByArrow(store, entry, extend, from);
    reveal(spot);
  }

  /** Home or End: selects the first or the last frame the gallery shows (pending tiles are not frames), gives it the cursor and brings it into view and focus. */
  function jumpCursor(edge: 'first' | 'last'): void {
    const id = edge === 'first' ? store.order[0] : store.order.at(-1);
    const spot = id === undefined ? undefined : spotWhere((entry) => entry.id === id);
    if (id === undefined || spot === undefined) {
      return;
    }
    cursorKey.value = spot.place.key;
    store.select([id]);
    reveal(spot);
  }

  /**
   * Frames are being deleted: when they were the whole selection, the frame that takes their place is selected, given the cursor
   * and brought into view, so the next key goes on from there instead of from the top. A finger gets no ring (no keys to go on with).
   * Focus is not moved: the tile that had it is gone, and the page takes the arrows then.
   */
  function leaveDeleted(ids: readonly FrameId[]): void {
    const gone = new Set(ids);
    if (touch.value || store.selected.length === 0 || !store.selected.every((id) => gone.has(id))) {
      return;
    }
    const heir = heirAfterRemoval(store.order, gone);
    const spot = heir === undefined ? undefined : spotWhere((entry) => entry.id === heir);
    if (heir !== undefined && spot !== undefined) {
      store.select([heir]);
      cursorKey.value = spot.place.key;
      reveal(spot, false);
    }
  }

  return { cursorKey, tabKey, moveCursor, jumpCursor, leaveDeleted };
}
