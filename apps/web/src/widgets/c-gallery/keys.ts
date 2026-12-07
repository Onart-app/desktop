import { frameActionForKey } from '../../features/frame-actions/index.ts';
import {
  arrowOf,
  isHome,
  notePressed,
  shortcutOf,
  shortcutPressed,
} from '../../shared/lib/index.ts';

import type { Arrow, KeyPress } from '../../shared/lib/index.ts';

import type { FrameActionId } from '../../features/frame-actions/index.ts';

/** What a key press means to the gallery. */
export type GalleryKey =
  /** Fewer tiles of a shape to a row (1) or more (-1): the gallery picks the slider's height (`nextRowHeight`). */
  | { kind: 'rows'; direction: 1 | -1 }
  /** Esc: drop the selection. */
  | { kind: 'clear' }
  /** Ctrl+F: the search field takes the head's place. */
  | { kind: 'search' }
  /** An arrow key: move the selection; with Shift (`extend`) the run from the anchor grows instead. */
  | { kind: 'move'; direction: Arrow; extend: boolean }
  /** Home or End: the cursor goes to the first or the last frame the gallery shows and selects it. */
  | { kind: 'edge'; edge: 'first' | 'last' }
  /** A frame action of the menu's list. */
  | { kind: 'action'; action: FrameActionId };

/** The part of a keyboard event the gallery reads. */
export interface GalleryKeyEvent extends KeyPress {
  key: string;
  /** The key is held down: the browser's auto-repeat. */
  repeat?: boolean;
}

/** An arrow key moves the cursor, or with Shift extends the selection (the rows `gallery.move` and `gallery.extend`). */
function arrowKeyOf(event: GalleryKeyEvent, id: string | null): GalleryKey | undefined {
  const direction = arrowOf(event);
  if (direction === null || (id !== 'gallery.move' && id !== 'gallery.extend')) {
    return undefined;
  }
  return { kind: 'move', direction, extend: id === 'gallery.extend' };
}

/** What the row `id` asks of the gallery, or undefined when it is not the gallery's own or its condition refuses it. */
function ownKeyOfRow(
  event: GalleryKeyEvent,
  id: string | null,
  hasSelection: boolean,
): GalleryKey | undefined {
  if (id === 'gallery.clear') {
    return hasSelection ? { kind: 'clear' } : undefined;
  }
  if (id === 'gallery.search') {
    return { kind: 'search' };
  }
  if (id === 'gallery.edge') {
    return { kind: 'edge', edge: isHome(event) ? 'first' : 'last' };
  }
  const direction = id === 'gallery.rows-more' ? 1 : id === 'gallery.rows-less' ? -1 : undefined;
  return (
    arrowKeyOf(event, id) ?? (direction === undefined ? undefined : { kind: 'rows', direction })
  );
}

/** The gallery's own keys: Esc, the arrows, Home / End and «+» / «−»; undefined for any other chord. Only the key that acts is marked used. */
function ownKey(event: GalleryKeyEvent, hasSelection: boolean): GalleryKey | undefined {
  const id = shortcutOf(event, 'gallery');
  const key = ownKeyOfRow(event, id, hasSelection);
  if (key !== undefined) {
    notePressed(event, id);
  }
  return key;
}

/** What Del asks of the pending tile under the pointer: take off its one job, or (Shift) its whole turn. */
export type PendingKey = 'job' | 'turn';

/** The part of a keyboard event the pending tile's key reads. */
export type PendingKeyEvent = Pick<
  GalleryKeyEvent,
  'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat'
>;

/**
 * The cancel a press stands for on a hovered pending tile, or null: Del takes off the job, Shift+Del the turn;
 * never with Ctrl, Cmd or Alt, and never repeated (a held key must not cancel the next tile too).
 */
export function pendingKeyOf(event: PendingKeyEvent): PendingKey | null {
  if (event.repeat) {
    return null;
  }
  switch (shortcutPressed(event, 'pending')) {
    case 'queue.cancel-job':
      return 'job';
    case 'queue.cancel-turn':
      return 'turn';
    default:
      return null;
  }
}

/**
 * What a key press asks of the gallery, or null when it is not the gallery's: «+» and «−» resize the
 * rows, Ctrl+F opens the search, Esc clears a selection (and only then, so it stays free for others), the arrows move it (with
 * Shift they extend it, with Ctrl or Alt they do nothing), Home and End take it to the first and the last frame, and every other chord is a frame action (`frameActionForKey`).
 */
export function galleryKey(event: GalleryKeyEvent, hasSelection: boolean): GalleryKey | null {
  const own = ownKey(event, hasSelection);
  if (own !== undefined) {
    return own;
  }
  // a held key must not repeat a frame action (D would queue the same job again and again)
  const action = event.repeat === true ? null : frameActionForKey(event);
  return action === null ? null : { kind: 'action', action };
}
