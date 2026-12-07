import { computed, onScopeDispose, shallowRef, watch } from 'vue';

import { useDropHold } from '../../shared/lib/index.ts';
import {
  framesIn,
  frozen,
  grown,
  holdsPlace,
  orderCall,
  placed,
  placeOver,
  REORDER_HOLD,
} from './reorder.ts';
import { frameOrder } from './sections.ts';

import type { Place, TileHit } from './reorder.ts';
import type { GallerySection } from './sections.ts';
import type { CarryEnd } from '../../shared/lib/index.ts';
import type { OrderStep } from '../../features/frame-actions/index.ts';
import type { FrameId } from '@onart/contracts';
import type { ComputedRef, Ref } from 'vue';

/** What `useReorder` needs from the gallery. */
export interface ReorderDeps {
  /** The sections the gallery has now (the studio's, with the pending tiles). */
  live: () => GallerySection[];
  /**
   * The tile under a point of the screen in the layout on screen (the one `sections` gives, the block at its place); `null` when the
   * point is outside the gallery's area, `undefined` between tiles.
   */
  hitAt: (point: { x: number; y: number }) => TileHit | null | undefined;
  /** Sends the order (`was` is the frames of its section as they stood, for «Скасувати»); answers whether the studio took it. */
  commit: (step: OrderStep) => Promise<boolean>;
  /** Runs `change` so that the tiles glide to the boxes it gives them (the FLIP helper). */
  animate: (change: () => void) => void;
}

/** What `useReorder` gives the gallery. */
export interface Reorder {
  /** The frames carried now; empty when none. The tiles dim them. */
  carried: Readonly<Ref<ReadonlySet<FrameId>>>;
  /** The sections to lay out and draw: the live ones, frozen while a carry is out, with the block put at its place in reorder mode. */
  sections: ComputedRef<GallerySection[]>;
  /** A carry is out: the gallery's tiles must not be shifted by anything but the user's own reorder. */
  carrying: ComputedRef<boolean>;
  /** Reorder mode is on: the neighbours have parted and releasing places the block. */
  reordering: ComputedRef<boolean>;
  /** A press on a tile may become a carry of `ids` (`key` is the tile pressed); nothing shows until the first `move`. */
  begin: (ids: readonly FrameId[], key: string) => void;
  /** The pointer moved with the frames carried: `onTarget` when a drop target (a project row) is under it. */
  move: (point: { x: number; y: number }, onTarget: boolean) => void;
  /** The carry ended. */
  end: (end: CarryEnd) => void;
  /** The key of the tile the pointer has rested on, waiting for the hold to pass; null otherwise. The tile wears a quiet ring. */
  holding: Readonly<Ref<string | null>>;
  /** The view moved under a still pointer (the gallery scrolled): decide again. */
  recheck: () => void;
}

/** What the gallery shows while a carry is out, and the state behind it. */
function useShown(deps: ReorderDeps) {
  const carried = shallowRef<ReadonlySet<FrameId>>(new Set());
  /** The block being placed: the carried frames, kept after the drop while the order is held. */
  const moving = shallowRef<ReadonlySet<FrameId>>(new Set());
  const snapshot = shallowRef<GallerySection[] | null>(null);
  const place = shallowRef<Place | null>(null);
  const mode = shallowRef(false);
  const base = computed(() =>
    snapshot.value === null ? deps.live() : frozen(snapshot.value, deps.live()),
  );
  // a page the user scrolled to while carrying (the autoscroll at the list's edge) joins the frozen flow at its end
  watch(
    () => deps.live(),
    (live) => {
      if (snapshot.value !== null) {
        snapshot.value = grown(snapshot.value, live);
      }
    },
  );
  const sections = computed(() =>
    place.value === null ? base.value : placed(base.value, moving.value, place.value),
  );
  return { carried, moving, snapshot, place, mode, base, sections };
}

/** The pointer resting over a tile: `rest(key)` starts the hold when the tile changes, and `enter` is called when it has passed. */
function useHold(enter: () => void) {
  let key: string | null = null;
  let timer = 0;
  /** The tile the hold waits on, for the ring it wears until the hold has passed. */
  const waiting = shallowRef<string | null>(null);
  onScopeDispose(() => {
    window.clearTimeout(timer);
  });
  return {
    waiting,
    rest(next: string | null): void {
      if (next !== key) {
        key = next;
        window.clearTimeout(timer);
        waiting.value = next;
        if (next !== null) {
          timer = window.setTimeout(() => {
            waiting.value = null;
            enter();
          }, REORDER_HOLD);
        }
      }
    },
    resting: (): boolean => key !== null,
    stop(): void {
      key = null;
      waiting.value = null;
      window.clearTimeout(timer);
    },
  };
}

/** The state `useShown` keeps, which the pointer's side of the reorder moves. */
type Shown = ReturnType<typeof useShown>;

/**
 * Where the pointer aims while frames are carried: the place under it (`placeOver` on the layout the carry began with), the hold
 * that starts reorder mode and, in the mode, the place that follows the pointer at once. A pointer that leaves the gallery's area or
 * reaches a drop target leaves the mode.
 */
function useAim(deps: ReorderDeps, shown: Shown) {
  const { mode, place, snapshot, moving } = shown;
  let grabbed = '';
  let point: { x: number; y: number } | null = null;
  let onTarget = false;
  /** The place under the pointer now, before the hold has passed. */
  let candidate: Place | undefined;

  /** Where the pointer stood when the place last changed: the place holds until the pointer has moved `PLACE_HOLD_DISTANCE` away. */
  let settledAt: { x: number; y: number } | null = null;

  function setPlace(next: Place | null): void {
    if (next?.anchorKey !== place.value?.anchorKey || next?.side !== place.value?.side) {
      settledAt = point;
      deps.animate(() => {
        place.value = next;
      });
    }
  }

  const hold = useHold(() => {
    mode.value = true;
    setPlace(candidate ?? null);
  });

  /** The place the pointer is over now; `null` when it is outside the gallery or over a drop target. */
  function candidateAt(at: { x: number; y: number }): Place | null | undefined {
    const hit = onTarget ? null : deps.hitAt(at);
    if (hit === null) {
      return null;
    }
    return hit === undefined
      ? undefined
      : placeOver(shown.base.value, moving.value, grabbed, { ...hit, x: at.x });
  }

  function recheck(): void {
    if (snapshot.value === null || point === null) {
      return;
    }
    const found = candidateAt(point);
    if (found === null) {
      // nothing of ours to place here
      if (mode.value || hold.resting()) {
        mode.value = false;
        hold.stop();
        candidate = undefined;
        setPlace(null);
      }
      return;
    }
    candidate = found;
    if (!mode.value) {
      hold.rest(found?.anchorKey ?? null);
    } else if (found !== undefined && !holdsPlace(settledAt, point)) {
      // in the mode a new target updates the place at once; a gap or a carried tile keeps the one it has, and so does a
      // pointer that has not left the spot where the last place was taken (the tiles that parted may stand under it now)
      setPlace(found);
    }
  }

  return {
    /** The tile `key` was pressed. */
    grab(key: string): void {
      grabbed = key;
    },
    /** The pointer is at `next`, over a drop target or not. */
    aim(next: { x: number; y: number }, over: boolean): void {
      point = next;
      onTarget = over;
      recheck();
    },
    /** The view moved under a still pointer: what is under it counts at once. */
    rescan: (): void => {
      settledAt = null;
      recheck();
    },
    /** The tile key the hold waits on, until it has passed. */
    waiting: hold.waiting,
    /** The carry is over: nothing is aimed at. */
    clear(): void {
      hold.stop();
      point = null;
      settledAt = null;
      onTarget = false;
      candidate = undefined;
    },
  };
}

/**
 * The gallery's reorder by dragging. While frames are carried (`begin` … `end`) the gallery freezes the
 * order of its tiles (`frozen`). When the pointer rests {@link REORDER_HOLD} ms over a tile that can take the block
 * (`placeOver`), reorder mode starts: `sections` shows the block next to that tile — before it over its left half, after it over
 * its right half — and moving over other tiles updates the place at once. Releasing in reorder mode sends the order
 * (`orderCall`) and holds the shown order until the studio's lists catch up; Esc, a right click and a release over a drop target
 * place nothing, and the tiles glide back. A pointer that leaves the gallery's area, or reaches a drop target, leaves the mode.
 */
export function useReorder(deps: ReorderDeps): Reorder {
  const shown = useShown(deps);
  const { carried, moving, snapshot, place, mode } = shown;
  const aim = useAim(deps, shown);

  /** Puts the live lists back on screen: no snapshot, no place, nothing carried. */
  function release(): void {
    mode.value = false;
    place.value = null;
    snapshot.value = null;
    moving.value = new Set();
  }
  // the frames' order, not the sections: a pending tile's progress or a vote is no sign that the lists show the drop
  const dropped = useDropHold(
    () => frameOrder(deps.live()).join('\n'),
    () => {
      deps.animate(release);
    },
  );

  /** The frames of the press on a tile; a plain click stays one, and leaves an order still held alone. */
  let pressed: ReadonlySet<FrameId> | null = null;

  function begin(ids: readonly FrameId[], key: string): void {
    pressed = new Set(ids);
    aim.grab(key);
  }

  function move(next: { x: number; y: number }, over: boolean): void {
    if (pressed !== null) {
      // the press became a carry: an order still held gives way, the order freezes and the carried tiles dim
      dropped.cancel();
      release();
      moving.value = pressed;
      snapshot.value = deps.live();
      carried.value = pressed;
      pressed = null;
    }
    aim.aim(next, over);
  }

  function end(finished: CarryEnd): void {
    pressed = null;
    if (!finished.moved) {
      return;
    }
    const at = place.value;
    const call =
      finished.dropped && !finished.onTarget && mode.value && at !== null
        ? orderCall(shown.base.value, moving.value, at)
        : undefined;
    const was = at === null ? [] : framesIn(shown.base.value, at.sectionKey);
    aim.clear();
    carried.value = new Set();
    mode.value = false;
    if (call === undefined) {
      deps.animate(release);
    } else {
      // the block stays where it was dropped until the lists show it (or the studio refused it)
      dropped.start(deps.commit({ call, was }));
    }
  }

  return {
    carried,
    sections: shown.sections,
    carrying: computed(() => snapshot.value !== null),
    reordering: computed(() => mode.value),
    begin,
    move,
    end,
    recheck: aim.rescan,
    holding: aim.waiting,
  };
}
