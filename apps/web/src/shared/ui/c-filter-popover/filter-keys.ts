/** The two panes of the filter popover. */
export type FilterPane = 'fields' | 'values';

import { arrowOf, isEnd, isEnter, isEscape, isHome, isSpace } from '../../lib/index.ts';

import type { ControlKeyEvent } from '../../lib/index.ts';
import type { FilterGrowth } from './filter-pages.ts';

/** What a key does in the popover. */
export type FilterKeyAction =
  /** Moves the focus along the pane by `by` rows (±Infinity: to the end); `draw` first brings in the values the list has not drawn yet. */
  | { readonly kind: 'move'; readonly by: number; readonly draw?: FilterGrowth }
  /** → from a field: the focus goes to its values. */
  | { readonly kind: 'to-values' }
  /** ← from a value: the focus goes back to its field. */
  | { readonly kind: 'to-fields' }
  /** The phone's «Назад»: from the values to the fields list. */
  | { readonly kind: 'back' }
  /** Space or Enter on a row: it is pressed once. */
  | { readonly kind: 'press' }
  /** Esc in the search field that holds text: the text goes, the popover stays. */
  | { readonly kind: 'clear-search' };

/** What the popover knows when a key is pressed. */
export interface FilterKeyContext {
  readonly key: string;
  readonly pane: FilterPane;
  /** The key is heard by a text field (the values' search): it keeps the caret keys and the space. */
  readonly typing: boolean;
  /** The text field that hears the key holds text. */
  readonly hasText: boolean;
  /** The popover is the phone's sheet. */
  readonly phone: boolean;
  /** The phone shows one field's values, not the list of fields. */
  readonly drilled: boolean;
  /** The key is heard by a button row. */
  readonly onRow: boolean;
  /** The values pane holds values the list has not drawn yet (a long field's next pages). */
  readonly undrawn: boolean;
  /** The key is heard by the last value row drawn. */
  readonly onLast: boolean;
}

/** The rows ↑ ↓ Home End move the focus by, along a pane (±Infinity: to the end), or undefined for another key. */
function moveBy(press: ControlKeyEvent): number | undefined {
  const arrow = arrowOf(press);
  if (arrow === 'down') {
    return 1;
  }
  if (arrow === 'up') {
    return -1;
  }
  if (isHome(press)) {
    return -Infinity;
  }
  return isEnd(press) ? Infinity : undefined;
}
const BACK: FilterKeyAction = { kind: 'back' };
const CLEAR_SEARCH: FilterKeyAction = { kind: 'clear-search' };

/** → and ← between the panes; the search field keeps its caret, and the phone shows one pane at a time. */
function sideways(context: FilterKeyContext): FilterKeyAction | null {
  const { pane, typing, phone } = context;
  if (typing) {
    return null;
  }
  if (arrowOf({ key: context.key }) === 'right') {
    return pane === 'fields' && !phone ? { kind: 'to-values' } : null;
  }
  if (pane !== 'values') {
    return null;
  }
  return phone ? BACK : { kind: 'to-fields' };
}

/** ↑ ↓ Home End along a pane; Home and End stay the caret's in the search field. ↓ on the last drawn value brings the next page, End all that is left. */
function along(press: ControlKeyEvent, context: FilterKeyContext): FilterKeyAction | null {
  const by = moveBy(press);
  if (by === undefined || (context.typing && !Number.isFinite(by))) {
    return null;
  }
  if (context.pane === 'values' && context.undrawn) {
    if (by === Infinity) {
      return { kind: 'move', by, draw: 'all' };
    }
    if (by === 1 && context.onLast) {
      return { kind: 'move', by, draw: 'page' };
    }
  }
  return { kind: 'move', by };
}

/** Esc: clears a search field that holds text; on the phone, inside a field, it is «Назад». */
function escaped(context: FilterKeyContext): FilterKeyAction | null {
  if (context.typing && context.hasText) {
    return CLEAR_SEARCH;
  }
  return context.phone && context.drilled ? BACK : null;
}

/**
 * The popover's key table: ↑ ↓ and Home / End move inside a pane, → goes from a field to its values and ← back (the phone
 * shows one pane at a time, so ← is «Назад» there; in a long field ↓ on the last drawn value brings the next page and End all of them), Space and Enter press a row, Esc in a search field that holds text clears it, and on
 * the phone Esc inside a field is «Назад» before it is «закрити». Anything else is not the popover's and gives `null`.
 */
export function filterKeyAction(context: FilterKeyContext): FilterKeyAction | null {
  const press: ControlKeyEvent = { key: context.key };
  if (moveBy(press) !== undefined) {
    return along(press, context);
  }
  const arrow = arrowOf(press);
  if (arrow === 'right' || arrow === 'left') {
    return sideways(context);
  }
  if (isEscape(press)) {
    return escaped(context);
  }
  const pressing = isSpace(press) || isEnter(press);
  return pressing && context.onRow && !context.typing ? { kind: 'press' } : null;
}
