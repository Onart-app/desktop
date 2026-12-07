import { onBeforeUnmount, onMounted } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { isOrderAction, viewAction } from '../../features/frame-actions/index.ts';
import { holdBookmarkKey, keyIsForElse, keyIsInLayer, shortcutOf } from '../../shared/lib/index.ts';
import { galleryKey } from './keys.ts';

import type { FrameId } from '@onart/contracts';
import type { Ref } from 'vue';
import type { FrameActionId } from '../../features/frame-actions/index.ts';
import type { Arrow } from '../../shared/lib/index.ts';
import type { GalleryKey } from './keys.ts';

/** What `useGalleryKeys` needs from the gallery. */
export interface GalleryKeysDeps {
  /** The gallery's own box: a button outside it belongs to another part of the page. */
  root: Readonly<Ref<HTMLElement | null>>;
  /** The scroll area: a click on its empty place focuses it, and the arrows are the gallery's then. */
  scroller: Readonly<Ref<HTMLElement | null>>;
  /** The trash view is open: Del deletes for good there and U puts back. */
  trash: Readonly<Ref<boolean>>;
  /** This device may delete for good (the PC). */
  canPurge: Readonly<Ref<boolean>>;
  /** Shift turns «У кошик» into the delete for good here. */
  shiftForGood: Readonly<Ref<boolean>>;
  /** Does `action` on `ids`; false when it did nothing. */
  run: (action: FrameActionId, ids: readonly FrameId[]) => boolean;
  moveCursor: (direction: Arrow, extend: boolean) => void;
  /** Home or End: the cursor goes to the first or the last frame. */
  jumpCursor: (edge: 'first' | 'last') => void;
  /** Fewer tiles of a shape to a row (1) or more (-1). */
  stepRows: (direction: 1 | -1) => void;
  /** Del over a waiting job's tile; true when the key was taken. */
  pendingKey: (event: KeyboardEvent) => boolean;
  /** A menu of the gallery is open: its keys are its own. */
  menuOpen: () => boolean;
  /** Ctrl+F: puts the search field in the head's place and focuses it. */
  openSearch: () => void;
}

/**
 * Whether a press is Ctrl+F for the gallery's search: it works in a text field too, as Ctrl+P does, and keeps the browser's own find shut;
 * a menu or a dialog keeps its keys.
 */
const searchKey = (event: KeyboardEvent, target: Element | null, menuOpen: boolean): boolean =>
  !event.defaultPrevented &&
  !menuOpen &&
  !keyIsInLayer(target) &&
  shortcutOf(event, 'gallery') === 'gallery.search';

/**
 * The cursor's keys (the arrows, Home, End) belong to a tile, to the gallery's own scroll area (a click on its empty place
 * focuses it) or to the page when nothing has focus; to a slider or a menu otherwise.
 */
function cursorKeyHeard(
  event: KeyboardEvent,
  target: Element | null,
  scroller: Element | null,
): boolean {
  const heard =
    (target !== null && target.closest('[data-tile-key]') !== null) ||
    (target !== null && target === scroller) ||
    document.activeElement === document.body;
  if (heard) {
    event.preventDefault();
  }
  return heard;
}

const onButton = (target: Element | null): boolean =>
  target !== null && target.closest('button') !== null;
const textSelected = (): boolean => (window.getSelection()?.toString() ?? '') !== '';

/** Whether a key meant for `action` must be left to the browser: Space on a button, Ctrl+C (the picture) over selected text. */
function leftToBrowser(action: FrameActionId, target: Element | null): boolean {
  return (action === 'open' && onButton(target)) || (action === 'copy-image' && textSelected());
}

/**
 * The keys of the gallery: on the selection, or on the tile under the pointer when nothing is selected. A key goes to the gallery
 * unless it is already handled, a menu is open, or it is aimed at a field or a dialog (`keyIsElsewhere`). A button keeps focus after
 * a press, so keys pass through it — but a button outside the gallery (a panel's, the bar's) is no sign that the frames are meant
 * he selected before: its keys act on the tile under the pointer and on nothing else. Call it in `setup`.
 */
export function useGalleryKeys(deps: GalleryKeysDeps) {
  const store = useFrameStore();

  /** Whether a key press or a paste is for something else: already handled, a menu is open, or it goes to a field or a dialog. */
  function keyIsElsewhere(event: Event, target: Element | null): boolean {
    return event.defaultPrevented || deps.menuOpen() || keyIsForElse(target);
  }

  /** Whether `target` is a button that stands outside the gallery. */
  function outsideButton(target: Element | null): boolean {
    return onButton(target) && deps.root.value !== null && !deps.root.value.contains(target);
  }

  /** The frames a key acts on: see `useFrameStore().targets`; from a button outside the gallery, only the tile under the pointer. */
  function idsOf(action: FrameActionId, target: Element | null): readonly FrameId[] {
    if (outsideButton(target)) {
      return store.hovered === null ? [] : [store.hovered];
    }
    // the order keys repeat on a frame that moves under a still pointer: they act on the selection whenever there is one
    return isOrderAction(action) && store.selected.length > 0 ? store.selected : store.targets();
  }

  function runKeyAction(action: FrameActionId, event: KeyboardEvent, target: Element | null): void {
    // Ctrl+D is the studio's, with nothing chosen or where the action is not offered too: the browser's bookmark dialog never opens
    holdBookmarkKey(event);
    // in the trash Del deletes for good (on the PC), U puts back, and the keys of what a trashed frame cannot do are not taken
    const wanted = viewAction(action, deps.trash.value, deps.shiftForGood.value);
    if (wanted === null || (wanted === 'purge' && !deps.canPurge.value)) {
      return;
    }
    const ids = idsOf(wanted, target);
    if (ids.length === 0 && outsideButton(target)) {
      return;
    }
    if (!leftToBrowser(wanted, target) && deps.run(wanted, ids)) {
      event.preventDefault();
    }
  }

  function handleKey(key: GalleryKey, event: KeyboardEvent, target: Element | null): void {
    if (key.kind === 'action') {
      runKeyAction(key.action, event, target);
    } else if (key.kind === 'move') {
      if (cursorKeyHeard(event, target, deps.scroller.value)) {
        deps.moveCursor(key.direction, key.extend);
      }
    } else if (key.kind === 'edge') {
      if (cursorKeyHeard(event, target, deps.scroller.value)) {
        deps.jumpCursor(key.edge);
      }
    } else {
      event.preventDefault();
      if (key.kind === 'rows') {
        deps.stepRows(key.direction);
      } else if (key.kind === 'search') {
        deps.openSearch();
      } else {
        store.clear();
      }
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    const elsewhere = keyIsElsewhere(event, target) && !searchKey(event, target, deps.menuOpen());
    if (elsewhere) {
      holdBookmarkKey(event); // a menu or a dialog has the key, but Ctrl+D is still the studio's
    }
    if (elsewhere || deps.pendingKey(event)) {
      return;
    }
    const key = galleryKey(event, store.selected.length > 0);
    if (key !== null) {
      handleKey(key, event, target);
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeydown);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
  });

  return { keyIsElsewhere };
}
