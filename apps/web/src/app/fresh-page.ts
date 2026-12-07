import { isRecord } from '@onart/contracts';

import { w } from '../shared/i18n/index.ts';
import { notify } from '../shared/lib/index.ts';
import { showToast } from '../shared/ui/index.ts';

/** How long the offer stays: the user decides when to take it, and a draft may stand. */
const OFFER_TTL_MS = 30_000;

/** What {@link createFreshPage} is built from. */
export interface FreshPageOptions {
  /** The stamp this page was built as; undefined (a dev server, a test) makes the check do nothing. */
  own: string | undefined;
  /** The stamp the server serves now; undefined when it cannot be read (offline, a restart, no `build.json`). */
  fetchStamp: () => Promise<string | undefined>;
  /** Whether the user can see the page now: an offer he cannot see would run out unseen and never come again. */
  seen: () => boolean;
  /** Tells the user a newer build is served. */
  offer: () => void;
}

/** The check of whether the server serves a newer build than this page runs. */
export interface FreshPage {
  /** Looks at the served stamp now, while the page is seen, and offers once per new stamp. */
  check: () => Promise<void>;
}

/**
 * The page's knowledge of a new build: after a merge the window stays on the old build until it is reloaded.
 * The page compares its own stamp with the served one when the event stream resumes and when the window regains focus, never on a
 * clock of its own; a resume the user cannot see waits for the focus that follows. A different stamp is offered once (a later, third
 * build is offered again), and nothing reloads by itself.
 */
export function createFreshPage({ own, fetchStamp, seen, offer }: FreshPageOptions): FreshPage {
  let offered: string | undefined;
  return {
    check: async () => {
      if (own === undefined || !seen()) {
        return;
      }
      const served = await fetchStamp();
      if (served !== undefined && served !== own && served !== offered) {
        offered = served;
        offer();
      }
    },
  };
}

/** The served stamp from `build.json` next to the page (`/app/build.json`, never cached); undefined for anything unreadable. */
async function fetchServedStamp(): Promise<string | undefined> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}build.json`, { cache: 'no-store' });
    const body: unknown = response.ok ? await response.json() : undefined;
    return isRecord(body) && typeof body.stamp === 'string' ? body.stamp : undefined;
  } catch {
    // offline or mid-restart: the check tries again at the next resume or focus
    return undefined;
  }
}

/**
 * The quiet toast «Є нова версія інтерфейсу» with «Оновити», which reloads the page (`reload`: the browser's, unless a test brings its
 * own); it is also a `notice` row with the same press, which stays in «Сповіщення» after the toast has gone.
 */
export function offerReload(
  reload: () => void = () => {
    location.reload();
  },
): void {
  const text = w().web.app.newVersion;
  notify({ text, tone: 'notice', action: reload });
  showToast({ text, action: { label: w().web.app.reload, run: reload }, ttl: OFFER_TTL_MS });
}

/** This page's check, on the real stamp, the served `build.json`, the clock and the toast. */
export function pageFreshness(): FreshPage {
  return createFreshPage({
    own: typeof __BUILD_STAMP__ === 'undefined' ? undefined : __BUILD_STAMP__,
    fetchStamp: fetchServedStamp,
    seen: () => document.hasFocus(),
    offer: () => {
      offerReload();
    },
  });
}

/** Runs `check` whenever `target` (the window) regains focus; returns the function that stops it. */
export function checkOnFocus(
  target: Pick<Window, 'addEventListener' | 'removeEventListener'>,
  check: () => Promise<void>,
): () => void {
  const onFocus = (): void => {
    void check();
  };
  target.addEventListener('focus', onFocus);
  return () => {
    target.removeEventListener('focus', onFocus);
  };
}
