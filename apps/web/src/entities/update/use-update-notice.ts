import { computed, shallowRef } from 'vue';

import { useUpdateStatus } from './queries.ts';
import { isInstalling } from './update-view.ts';

/** Where this client remembers the version whose notice it dismissed (a browser tab and the app window are two clients, each with its own). */
const SEEN_KEY = 'onart.update-notice-seen';

/** The version dismissed last; a blocked storage or none gives null. */
function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

/**
 * The notice of a newer release (the update modal): it opens once per version on this client, on the first `update.status` that carries a
 * version it has not dismissed, and not while an update is under way. `dismiss` remembers the version (any way of closing it: «Пізніше»,
 * Esc, the backdrop, «Оновити»), so the same version never opens it again here; a newer one does. Call it in `setup`.
 */
export function useUpdateNotice() {
  const status = useUpdateStatus();
  const seen = shallowRef(readSeen());
  const release = computed(() => status.data.value?.available ?? null);
  const open = computed(
    () =>
      release.value !== null &&
      release.value.version !== seen.value &&
      !isInstalling(status.data.value),
  );

  /** Remembers the version that stands as dismissed on this client. */
  function dismiss(): void {
    const version = release.value?.version;
    if (version === undefined) {
      return;
    }
    seen.value = version;
    try {
      localStorage.setItem(SEEN_KEY, version);
    } catch {
      // a blocked storage only lets the notice open again at the next visit
    }
  }

  return { release, open, dismiss };
}
