import { watch } from 'vue';

import { useSettings } from '../entities/settings/index.ts';

/** Where the page is served from: the parts of `location` the follow needs. */
export interface PageAddress {
  href: string;
  port: string;
  pathname: string;
}

/** The studio serves its page under this path; a page served by anything else (the dev server) is never moved. */
const STUDIO_PAGE = '/app/';

/**
 * The address the page moves to when the studio moved to `next` from `previous`: the same page on the new port. `null` when the
 * page is not served by the studio from `previous` (another origin: the dev server, a reverse proxy), so it stays where it is.
 */
export function followedAddress(
  previous: number | undefined,
  next: number | undefined,
  page: PageAddress,
): string | null {
  if (
    previous === undefined ||
    next === undefined ||
    previous === next ||
    page.port !== String(previous) ||
    !page.pathname.startsWith(STUDIO_PAGE)
  ) {
    return null;
  }
  const moved = new URL(page.href);
  moved.port = String(next);
  return moved.href;
}

/**
 * Keeps the page with the studio when its port moves live (`network.port`, `networkInForce.port`): the old port closes to new
 * connections, so the window (the PC's browser tab or the shell's, the phone) loads the same page from the new one. The app root
 * calls it once.
 */
export function useFollowStudioPort(): void {
  const settings = useSettings();
  watch(
    () => settings.data.value?.networkInForce.port,
    (next, previous) => {
      const address = followedAddress(previous, next, window.location);
      if (address !== null) {
        window.location.replace(address);
      }
    },
  );
}
