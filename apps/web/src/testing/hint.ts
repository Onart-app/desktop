import { nextTick } from 'vue';
import { vi } from 'vitest';

import { resetTooltipState, TOOLTIP_DELAY_MS } from '../shared/ui/index.ts';

/**
 * The words of the hint a `c-tooltip` shows when the mouse rests on `target` (its 400 ms run on a fake clock), or `undefined`
 * when there is none. The control must be mounted and its tooltip given its target (one `nextTick` after the mount).
 */
export async function hintOf(target: Element): Promise<string | undefined> {
  vi.useFakeTimers();
  resetTooltipState();
  try {
    target.dispatchEvent(new PointerEvent('pointerover', { pointerType: 'mouse', bubbles: true }));
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    await nextTick();
    await nextTick();
    const text = document.body.querySelector('[role="tooltip"]')?.textContent;
    return text?.trim();
  } finally {
    target.dispatchEvent(
      new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }),
    );
    await nextTick();
    vi.useRealTimers();
  }
}
