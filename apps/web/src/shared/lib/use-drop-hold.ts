import { onScopeDispose, watch } from 'vue';

import type { WatchSource } from 'vue';

/** How long a dropped order stays held when the studio takes it and its list does not change, in ms. */
const SETTLE_MS = 2000;

/** What `useDropHold` gives the owner of a drag. */
export interface DropHold {
  /** The drop was sent: the place stays held until `answer` and the list settle it. */
  start: (answer: Promise<boolean>) => void;
  /** Ends the hold without `release`, whatever is still to come (a new drag begins). */
  cancel: () => void;
}

/**
 * The place the user dropped something at, held on screen until the studio's list shows it (the gallery's frames, the panel's
 * projects). `release` ends the hold: at once on a refusal, when `list` changes after the answer or changed before it (the event
 * can beat the answer), else after {@link SETTLE_MS}. The answer of a hold that has ended is nobody's. Call it in `setup`.
 */
export function useDropHold(list: WatchSource, release: () => void): DropHold {
  /** Which hold an answer belongs to; the hold is on while `own` is the one that started it. */
  let serial = 0;
  let holding = false;
  let answered = false;
  let changed = false;
  let timer = 0;

  function end(): void {
    serial += 1;
    holding = false;
    window.clearTimeout(timer);
  }
  function finish(): void {
    end();
    release();
  }

  watch(list, () => {
    if (holding && answered) {
      finish();
    } else {
      changed = holding;
    }
  });
  onScopeDispose(end);

  return {
    start(answer) {
      end();
      const own = serial;
      holding = true;
      answered = false;
      changed = false;
      void answer.then((took) => {
        if (own !== serial) {
          return;
        }
        answered = true;
        if (took && !changed) {
          timer = window.setTimeout(finish, SETTLE_MS);
        } else {
          finish();
        }
      });
    },
    cancel: end,
  };
}
