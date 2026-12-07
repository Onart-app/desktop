import { isSpace, shortcutOf, shortcutPressed } from '../../shared/lib/index.ts';

import type { MaskTool } from '../../shared/ui/index.ts';

/** The tools of the area mode's bar: the two the layer paints with, the hand that moves the picture and paints nothing, and the boxes that lay out a frame's things. */
export type AreaTool = MaskTool | 'hand' | 'boxes';

/** What a key does while the area mode is on. */
export type MaskKey = 'brush' | 'eraser' | 'hand' | 'smaller' | 'bigger' | 'done' | 'leave';

/** What the mode's keys depend on besides the key itself. */
export interface MaskKeyContext {
  /** Focus is in a text field: it keeps its keys, Esc and Ctrl+Z among them. */
  typing: boolean;
  /** Focus is on a button, where Enter presses it. */
  onButton: boolean;
}

/** The mode's key of each row of the `mask` scope. */
const OF_ROW: Readonly<Record<string, MaskKey>> = {
  'mask.brush': 'brush',
  'mask.eraser': 'eraser',
  'mask.hand': 'hand',
  'mask.smaller': 'smaller',
  'mask.bigger': 'bigger',
  'mask.done': 'done',
  'mask.leave': 'leave',
};

/**
 * The key of the area mode a keydown asks for, or null when it is not one: B the brush, E the eraser, H the hand, [ and ] the tip's size, Enter
 * «Застосувати», Esc leaves the mode. The viewer reads these before its own keys. Ctrl+Z and Ctrl+Y are the action history's (each stroke is a
 * row of it). A held key fires once. Enter on a focused button is the button's; a text field keeps its keys.
 */
export function maskKeyOf(event: KeyboardEvent, context: MaskKeyContext): MaskKey | null {
  if (context.typing || event.repeat) {
    return null;
  }
  const id = shortcutPressed(event, 'mask');
  const key = id === null ? null : (OF_ROW[id] ?? null);
  return key === 'done' && context.onButton ? null : key;
}

/**
 * The tool that works now: a hand held (Space or the wheel's button) wins, else the chosen one, turned the other way (the brush erases, the
 * eraser paints) while Alt (Option) is held; the hand has no opposite. A stroke keeps the tool it began with (`stroking`), whatever Alt or the
 * hand does after its press; a window that lost the keys reads as Alt up (`useAltHeld`). The boxes have no opposite: Alt turns nothing there.
 */
export function toolInForce(
  chosen: AreaTool,
  altHeld: boolean,
  stroking: MaskTool | null = null,
  handHeld = false,
): AreaTool {
  if (stroking !== null) {
    return stroking;
  }
  if (handHeld || chosen === 'hand') {
    return 'hand';
  }
  if (!altHeld || chosen === 'boxes') {
    return chosen;
  }
  return chosen === 'brush' ? 'eraser' : 'brush';
}

/**
 * Whether Space is held for the temporary hand after `event`: its keydown starts the hold and its keyup (whatever the modifiers) ends it. Where
 * `skipped` (a text field keeps its space, a focused button presses itself) the key is not the hand's and any earlier hold stays as it was.
 */
export function spaceHeld(
  held: boolean,
  event: Pick<KeyboardEvent, 'type' | 'code' | 'key'>,
  skipped: boolean,
): boolean {
  if (!isSpaceKey(event)) {
    return held;
  }
  if (event.type === 'keyup') {
    return false;
  }
  return event.type === 'keydown' && !skipped ? true : held;
}

/** The `buttons` bit of the wheel's (middle) button. */
const WHEEL_BUTTON = 4;

/**
 * Whether the wheel's button is held for the temporary hand after `event`: its press on the stage starts the hold, and any pointer event that
 * finds the button up (its release, a release that went to another window) ends it.
 */
export function wheelHeld(
  held: boolean,
  event: Pick<PointerEvent, 'type' | 'button' | 'buttons'>,
  onStage: boolean,
): boolean {
  if (event.type === 'pointerdown' && event.button === 1) {
    return onStage || held;
  }
  return held && (event.buttons & WHEEL_BUTTON) !== 0;
}

/**
 * Whether a key event is the Space key, whatever modifiers are down by now (Ctrl pressed while Space is held must not leave a hold on): the
 * character, or, for another layout or an input tool, the physical key `preview.full-area` reads. The preview's pan and the area mode's
 * temporary hand are both held by it, and told on its keyup too.
 */
export const isSpaceKey = (event: Pick<KeyboardEvent, 'code' | 'key'>): boolean =>
  isSpace(event) ||
  shortcutOf(
    { code: event.code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false },
    'preview',
  ) === 'preview.full-area';
