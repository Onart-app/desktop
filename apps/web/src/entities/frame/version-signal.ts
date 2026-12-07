import { cardIdOf } from '@onart/contracts';
import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';

import type { CardId, Frame, FrameId } from '@onart/contracts';

/** Versions of one card that follow each other within this many ms are one run: the toast counts them together. */
export const VERSION_RUN_GAP_MS = 8000;

/**
 * The newest version an edit added to a card, as the event stream brings it (`frame.created`). The events table writes it
 * (`app/event-cache.ts`); `app/versions-watch.ts` reads it to offer «2 нові версії · Показати» and the card's tile pulses its versions
 * chip. `latest` is the newest version (a card's own id is opaque, so the viewer opens on that frame), `count` is how many versions
 * the card got in the run that is going on (one edit of ×2 is two), `seq` counts the arrivals so two in a row are two changes.
 * UI state only: the versions themselves are `frames.versions`.
 */
export const useVersionSignal = defineStore('version-signal', () => {
  const seq = ref(0);
  const card = shallowRef<CardId | null>(null);
  const latest = shallowRef<FrameId | null>(null);
  const count = ref(0);
  let last = 0;

  /**
   * Takes one `frame.created` in; only an active frame that joins a card that already stood counts (a new card is its own tile).
   * `ownSeed` says the frame is a seed of the request that founded its card (`isOwnSeed`): it is no new version.
   */
  function note(frame: Frame, now: number = Date.now(), ownSeed = false): void {
    const owner = cardIdOf(frame);
    if (owner === frame.id || frame.status !== 'active' || ownSeed) {
      return;
    }
    count.value = card.value === owner && now - last <= VERSION_RUN_GAP_MS ? count.value + 1 : 1;
    card.value = owner;
    latest.value = frame.id;
    last = now;
    seq.value += 1;
  }

  return { seq, card, latest, count, note };
});
