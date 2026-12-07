import { checkOnFocus, pageFreshness } from './fresh-page.ts';
import { watchSaveFailures } from './save-watch.ts';

/** What the page watches besides the studio's events: a new build of itself and the shell's broken saves. */
export interface PageWatch {
  /** Looks for a new build now (the event stream calls it when it resumes after a drop). */
  checkFresh(): void;
  /** Stops every watch. */
  stop(): void;
}

/** Starts the page's own watches: the new-build check (also when the window regains focus) and the broken-save toast. */
export function startPageWatch(): PageWatch {
  const fresh = pageFreshness();
  const stopFocus = checkOnFocus(window, fresh.check);
  const stopSaves = watchSaveFailures();
  return {
    checkFresh: () => {
      void fresh.check();
    },
    stop: () => {
      stopFocus();
      stopSaves();
    },
  };
}
