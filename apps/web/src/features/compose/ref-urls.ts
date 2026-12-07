import { watch } from 'vue';

import { useActStore } from '../../shared/lib/index.ts';
import { objectUrlOf, sweepUrls } from './draft-logic.ts';

import type { DraftRef, HeldUrl } from './draft-logic.ts';

/**
 * The owner of the object URLs of the draft's uploaded references, started once by the draft store. Whatever list the draft
 * takes as its references, its URLs are the draft's from that moment (a sync watch, so the time is the act's); a sweep after each tick
 * revokes every URL that no reference and no live row of the action history holds any more (`sweepUrls`). `refs` reads the draft's
 * references.
 */
export function ownRefUrls(refs: () => readonly DraftRef[]): void {
  let held = new Map<string, HeldUrl>();
  watch(
    refs,
    (list) => {
      const now = Date.now();
      for (const url of list.flatMap((ref) => objectUrlOf(ref) ?? [])) {
        if (!held.has(url)) {
          held.set(url, { since: now, left: null });
        }
      }
    },
    { flush: 'sync' },
  );
  watch(
    [refs, () => useActStore().rows],
    () => {
      const swept = sweepUrls(held, refs(), useActStore().rows, Date.now());
      held = swept.held;
      for (const url of swept.revoke) {
        URL.revokeObjectURL(url);
      }
    },
    // after the tick, when the act's own row is recorded
    { flush: 'post' },
  );
}

/**
 * Revokes the object URLs of freshly uploaded pictures that did not enter `refs` (a duplicate of one there, a base that already is the
 * base): they never reach the owner. Call it right after the pictures were offered to the draft.
 */
export function discardUnheld(items: readonly DraftRef[], refs: readonly DraftRef[]): void {
  for (const url of items.flatMap((item) => objectUrlOf(item) ?? [])) {
    if (!refs.some((ref) => ref.thumb === url)) {
      URL.revokeObjectURL(url);
    }
  }
}
