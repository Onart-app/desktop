import { showToast } from '../../shared/ui/index.ts';
import { actFailed, toastRefusal } from './memory-acts.ts';
import { helperNoRoomReason } from './memory-fit.ts';
import { useMemoryReadingStore } from './memory-reading.ts';
import { toastNoRoom } from './offer-toast.ts';

import type { StudioClient } from '../../shared/api/index.ts';

/**
 * The toast's «У памʼять» of a helper call that found the helper not in memory: it sends `memory.load` for the
 * LLM and, once the load is accepted (nothing refused: a helper already in memory counts), sends the same call again. The server checks the helper is in memory inside
 * its lane, so the re-send waits for the load's answer (two requests sent together could land in the other order and be refused
 * again). A refused load is toasted like any other load and the call is not repeated: one message for one event. When the reading
 * already says the memory has no room for the helper, nothing is sent: the toast turns into «Бракує памʼяті для моделі | Памʼять».
 */
export function loadHelperAndRetry(client: StudioClient, retry: () => void): void {
  if (helperNoRoomReason(useMemoryReadingStore().reading) !== null) {
    toastNoRoom();
    return;
  }
  void client.memory.load({ targets: [{ llm: true }] }).then(
    (result) => {
      toastRefusal(result);
      if (result.refused.length === 0) {
        retry();
      }
    },
    () => {
      showToast({ text: actFailed(), failed: true });
    },
  );
}
