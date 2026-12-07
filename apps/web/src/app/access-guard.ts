import { GUARD_ROUTE, guardLocation } from '../shared/lib/index.ts';

import type { Router } from 'vue-router';

/**
 * Sends the SPA to the guard page: called when the studio answers any call, query or the event stream
 * `UNAUTHORIZED`, that is, this device has not entered the password (or the password changed and it was signed out). The
 * guard remembers the page the person was on, so the right password brings them back. A replace, not a push: Back never
 * returns to a page that is only refusing. Already on the guard route (many calls fail at once): nothing. It waits for the first navigation to land, so a call refused while the app starts still remembers the page the address named.
 */
export function sendToGuard(router: Router): void {
  // the first calls are refused before the first navigation has landed: wait for it, so the page to come back to is the real one
  void router
    .isReady()
    .catch(() => undefined)
    .then(() => {
      const here = router.currentRoute.value;
      if (here.name !== GUARD_ROUTE) {
        return router.replace(guardLocation(here.fullPath));
      }
      return undefined;
    });
}
