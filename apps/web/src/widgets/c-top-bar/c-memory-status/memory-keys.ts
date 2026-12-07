import {
  arrowOf,
  isEnd,
  isHome,
  keyIsForElse,
  keyIsInLayer,
  shortcutPressed,
} from '../../../shared/lib/index.ts';

/** What a memory key asks for: [G] opens or closes the window, [Alt]+[G] opens it from a field too. */
export type MemoryKey = 'toggle' | 'open';

/** The part of a keyboard event the memory keys read. */
export interface MemoryKeyEvent {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
}

/**
 * The memory key a press stands for, or null: [G] by the physical key, with no Ctrl, Cmd, Alt or Shift, not already
 * handled, and not aimed at a field, a menu or a dialog; [Alt]+[G] (no other modifier) works in a field too, but not over a
 * menu or a dialog. The window's own [L] and [Shift]+[L] are read by the window, not here.
 */
export function memoryKey(event: MemoryKeyEvent, target: Element | null): MemoryKey | null {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) {
    return null;
  }
  const id = shortcutPressed(event, 'memory');
  if (id === 'memory.open-field') {
    return keyIsInLayer(target) ? null : 'open';
  }
  return id === 'memory.toggle' && !keyIsForElse(target) ? 'toggle' : null;
}

/**
 * What a key pressed inside the open window asks for: [G] closes it, [Shift]+[L] unloads everything, the
 * arrows, [Home] and [End] move between rows, [Enter] runs the focused row's (or group head's) trailing action.
 */
export type MemoryPopoverKey = 'close' | 'unload' | 'prev' | 'next' | 'first' | 'last' | 'act';

/** The window's list movement: ↑ ↓ walk the rows, Home and End jump to the ends; null for any other key. */
function listKeyOf(event: MemoryKeyEvent): MemoryPopoverKey | null {
  if (shortcutPressed(event, 'memory-list') !== 'memory.list') {
    return null;
  }
  if (isHome(event)) {
    return 'first';
  }
  if (isEnd(event)) {
    return 'last';
  }
  return arrowOf(event) === 'up' ? 'prev' : 'next';
}

/** The window's own keys: [G] closes, [Shift]+[L] unloads, [Enter] acts, and the rows' movement. */
function ownKeyOf(event: MemoryKeyEvent): MemoryPopoverKey | null {
  switch (shortcutPressed(event, 'local')) {
    case 'memory.toggle':
      return 'close';
    case 'memory.unload-all':
      return 'unload';
    case 'memory.act':
      return 'act';
    default:
      return listKeyOf(event);
  }
}

/**
 * The window's own keys, read by its element (the window takes the focus, and the page-wide keys ignore a dialog): [G] by the
 * physical key closes it, [Shift]+[L] unloads everything; ↑ ↓ Home End walk the rows
 * and [Enter] acts on the focused one (a focused button keeps its own [Enter]). No Ctrl, Cmd or Alt; a held key does not repeat
 * an act. Null for anything else.
 */
export function memoryPopoverKey(
  event: MemoryKeyEvent & { repeat?: boolean },
  target: Element | null = null,
): MemoryPopoverKey | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat === true) {
    return null;
  }
  const asked = ownKeyOf(event);
  return asked === 'act' && (target?.closest('button') ?? null) !== null ? null : asked;
}
