import { computed, shallowRef, watch } from 'vue';

import { useUpdateStatus } from './queries.ts';
import { isInstalling } from './update-view.ts';
import { useUpdateWindow } from './update-window.ts';

import type { UpdateRelease } from '@onart/contracts';

/** Where this client remembers the version whose notice it dismissed (a browser tab and the app window are two clients, each with its own). */
const SEEN_KEY = 'onart.update-notice-seen';
/** Where this client remembers the version whose «updated» window it has shown. */
const DONE_KEY = 'onart.update-done-seen';
/** Where this client keeps the release the running act installs: the news of the window that opens after the restart. */
const PENDING_KEY = 'onart.update-pending';

/** What the window tells of a release: its version, its day and its news (the studio's status holds the release only before the update). */
export type NoticeRelease = Pick<UpdateRelease, 'version' | 'notes' | 'publishedAt'>;

/** Which window stands: the notice of a newer version (with the act, once pressed) or the one after the update. */
type NoticeMode = 'update' | 'done';

/** A stored text; a blocked storage or none gives null. */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Stores a text; a blocked storage only lets the window open again at the next visit. */
function write(key: string, value: string | null): void {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // a blocked storage loses only the memory: the window may open once more
  }
}

/** The release kept for the window after the update, or null when none was kept or its text is not ours. */
function readPending(): NoticeRelease | null {
  const text = read(PENDING_KEY);
  if (text === null) {
    return null;
  }
  try {
    const { version, notes, publishedAt } = JSON.parse(text) as Partial<NoticeRelease>;
    return typeof version === 'string' && typeof notes === 'string'
      ? { version, notes, publishedAt: publishedAt ?? null }
      : null;
  } catch {
    return null;
  }
}

/** Keeps the release the act installs, for the window after the restart. */
const keepPending = ({ version, notes, publishedAt }: NoticeRelease): void => {
  write(PENDING_KEY, JSON.stringify({ version, notes, publishedAt }));
};

/**
 * The update window: the notice of a newer release and the act it starts, and the window after the update. The notice opens once per
 * version on this client, on the first `update.status` that carries a version it has not dismissed, and not while an update is under
 * way. Once open, and after a press on «Оновити» or on the top bar's button, it is held (`useUpdateWindow`): it stays through every state of
 * the act, a failed one included, until a way of closing it lets go. After the restart the first start on the version it updated to
 * opens «Оновлено до …» once per version on this client, with the news kept from the act (none on a client that did not see it run).
 * `dismiss` remembers the version (any way of closing it: «Пізніше», «Готово», Esc, the backdrop), so the same one never opens it
 * again here; a newer one does. `begin` is the press on «Оновити»: it remembers the version and holds the window. Call it in `setup`.
 */
export function useUpdateNotice() {
  const status = useUpdateStatus();
  const hold = useUpdateWindow();
  const seen = shallowRef(read(SEEN_KEY));
  const doneSeen = shallowRef(read(DONE_KEY));
  const pending = shallowRef(readPending());

  const available = computed(() => status.data.value?.available ?? null);
  const installing = computed(() => isInstalling(status.data.value));
  /** The version the act has put on this PC, once the new process runs. */
  const updatedTo = computed(() => {
    const act = status.data.value?.act;
    return act?.state === 'updated' || act?.state === 'engine' ? act.to : null;
  });

  const mode = computed<NoticeMode | null>(() => {
    if (updatedTo.value !== null) {
      return updatedTo.value === doneSeen.value ? null : 'done';
    }
    const release = available.value;
    if (release === null) {
      return null;
    }
    return hold.shown || (release.version !== seen.value && !installing.value) ? 'update' : null;
  });
  const release = computed<NoticeRelease | null>(() => {
    if (mode.value === 'done') {
      const to = updatedTo.value ?? '';
      return pending.value?.version === to
        ? pending.value
        : { version: to, notes: '', publishedAt: null };
    }
    return mode.value === 'update' ? available.value : null;
  });
  const open = computed(() => mode.value !== null);

  // the act at work keeps the release it installs: the window after the restart tells its news
  watch(
    [installing, available],
    ([working, next]) => {
      if (working && next !== null) {
        keepPending(next);
      }
    },
    { immediate: true },
  );
  // a notice that opened stays: an act that starts under it (a press on another device, the row in the settings) never takes it away; a window with
  // nothing left to tell lets go, so a later release opens by its own rule
  watch(
    mode,
    (now) => {
      if (now === 'update') {
        hold.show();
      } else if (now === null) {
        hold.hide();
      }
    },
    { immediate: true },
  );

  /** Remembers the version that stands as dismissed on this client. */
  function remember(): void {
    const version = available.value?.version;
    if (version !== undefined && mode.value !== 'done') {
      seen.value = version;
      write(SEEN_KEY, version);
    }
  }

  /** «Оновити» is pressed: the version is remembered and the window is held open through the act. */
  function begin(): void {
    remember();
    hold.show();
  }

  /** The window is closed by any way: the version it told of is remembered and the window lets go. */
  function dismiss(): void {
    if (mode.value === 'done') {
      doneSeen.value = updatedTo.value;
      write(DONE_KEY, updatedTo.value);
      write(PENDING_KEY, null);
      pending.value = null;
    } else {
      remember();
    }
    hold.hide();
  }

  return { release, open, begin, dismiss };
}
