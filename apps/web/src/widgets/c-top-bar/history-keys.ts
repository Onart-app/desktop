import { shortcutPressed } from '../../shared/lib/index.ts';
import { listOpenKey } from './queue-keys.ts';

import type { QueueKeyEvent } from './queue-keys.ts';
import type { KeyPress } from '../../shared/lib/index.ts';

/**
 * What a key on the focused row of the history's list asks for: `flip` (Enter) presses the row's right box (walks the journal to that row). A
 * held key does not repeat it. The arrows are the queue's (`rowFocusTarget` in `queue-keys.ts`); Ctrl+Z and Ctrl+Y work in the open
 * popover as everywhere (`app/act-keys.ts`).
 */
export function historyRowKey(event: KeyPress & { repeat?: boolean }): 'flip' | null {
  return event.repeat !== true && shortcutPressed(event, 'act-row') !== null ? 'flip' : null;
}

/** Whether a press is the key that opens and closes the history's list ([H]). Ctrl+Z is the act, not the list. */
export const historyOpenKey = (
  event: QueueKeyEvent & { repeat?: boolean },
  target: Element | null,
): boolean => listOpenKey(event, target, 'history');
