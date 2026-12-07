import { w } from '../../shared/i18n/index.ts';
import { useFrameStore } from '../../entities/frame/index.ts';
import {
  extendsSelection,
  startCarry,
  togglesSelection,
  useEdgeScroll,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { touchIntent } from './touch-intent.ts';

import type { FrameId } from '@onart/contracts';
import type { Ref } from 'vue';
import type { FrameActionId } from '../../features/frame-actions/index.ts';
import type { Reorder } from './use-reorder.ts';
import type { FrameEntry } from './sections.ts';
import type { TileGesture } from './touch-intent.ts';

/** The buzz that confirms a long press on a tile, in ms. */
const HOLD_BUZZ_MS = 10;

/** What `useTileGestures` needs from the gallery. */
export interface TileGesturesDeps {
  scroller: Readonly<Ref<HTMLElement | null>>;
  reorder: Reorder;
  /** The frames of this view have an order of their own: a carry may reorder them. */
  canOrder: Readonly<Ref<boolean>>;
  /** Does `action` on `ids`. */
  run: (action: FrameActionId, ids: readonly FrameId[]) => boolean;
  /** The cursor goes to the tile `key`. */
  cursorTo: (key: string) => void;
}

/** A short vibration that confirms a hold the moment it takes effect (Android; others have none). */
function buzz(): void {
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(HOLD_BUZZ_MS);
  }
}

/**
 * What a pointer or a finger does to a tile: click, Ctrl+click and Shift+click select, a tap opens and a long press selects
 * (by the pointer type, never the width), hover tells the store which tile keys act on, and a press that moves becomes a carry.
 * Call it in `setup`.
 */
export function useTileGestures({ scroller, reorder, canOrder, run, cursorTo }: TileGesturesDeps) {
  const store = useFrameStore();

  function onPick(entry: FrameEntry, event: MouseEvent): void {
    cursorTo(entry.key);
    store.click(entry.id, { toggle: togglesSelection(event), range: extendsSelection(event) });
  }

  // a finger on a tile (`touchIntent`): opening selects nothing (a ring left on the tile after «Назад» would read as a selection
  // that does not exist); a hold that takes effect buzzes once
  function onTouch(gesture: TileGesture, entry: FrameEntry): void {
    const intent = touchIntent(gesture, {
      selecting: store.selecting,
      here: store.selectedSet.has(entry.id),
    });
    cursorTo(entry.key);
    if (intent === 'open') {
      run('open', [entry.id]);
      return;
    }
    if (intent === 'none') {
      return;
    }
    if (intent === 'select') {
      store.select([entry.id]);
    } else {
      store.click(entry.id, { toggle: true, range: false });
    }
    store.startSelecting();
    if (gesture === 'long-press') {
      buzz();
    }
  }

  function onHover(entry: FrameEntry, over: boolean): void {
    if (over) {
      store.setHovered(entry.id);
    } else if (store.hovered === entry.id) {
      store.setHovered(null);
    }
  }

  /** The quick action of a tile's button: it acts on that frame alone. */
  function runOn(action: FrameActionId, entry: FrameEntry): void {
    run(action, [entry.id]);
  }

  function onScrollerClick(event: MouseEvent): void {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('[data-tile-key], [data-head], button') === null
    ) {
      store.clear();
    }
  }

  // A mouse press on a tile may become a carry: the frames follow the pointer inside the window, the cursor is a hand; in the
  // Electron shell, leaving the window turns it into an OS drag of the files (`startCarry`).
  // In a project the carry also reorders: held over a tile for a second it parts the neighbours (`useReorder`), and a release there
  // places the block; Esc, a right click or a release over a project row place nothing.
  // The list scrolls by itself while the carry rests near its top or bottom edge: the frames the pointer is heading for (a place for
  // the block, the next page) come to the pointer.
  const edgeScroll = useEdgeScroll(() => scroller.value);
  function onCarry(entry: FrameEntry, event: PointerEvent): void {
    const ids = store.selectedSet.has(entry.id) ? [...store.selected] : [entry.id];
    const started = startCarry(event, ids, {
      grabbed: entry.id,
      onFail: () => {
        showToast({ text: w().web.widgets.cGallery.dragFailed });
      },
      onMove: (point, onTarget) => {
        edgeScroll.aim(point.x, point.y);
        if (canOrder.value) {
          reorder.move(point, onTarget);
        }
      },
      onEnd: (finished) => {
        edgeScroll.stop();
        if (canOrder.value) {
          reorder.end(finished);
        }
      },
    });
    if (started && canOrder.value) {
      reorder.begin(ids, entry.key);
    }
  }

  return { onPick, onTouch, onHover, runOn, onScrollerClick, onCarry };
}
