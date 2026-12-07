import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { WorkspaceId } from '@onart/contracts';

const STORAGE_KEY = 'onart.workspace';

/** The workspace this device showed last, or null (nothing saved, or storage is blocked). */
function load(): WorkspaceId | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === null || saved === '' ? null : (saved as WorkspaceId);
  } catch {
    return null;
  }
}

function save(id: WorkspaceId): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // private window or blocked storage: the workspace is simply not remembered
  }
}

/**
 * The workspace this device showed last (UI state, Pinia): `/favorites`, `/trash` and `/` open it. It is a
 * convenience kept in `localStorage`, which may be missing; whether the id still names a workspace is for
 * `chooseWorkspace` to say, so a deleted one falls back to the first. It also carries the one request between menus and the
 * panel: «Новий простір» asks that the new workspace's settings open with its name selected (`askSettings`), whichever menu made it.
 */
export const useWorkspaceStore = defineStore('workspace', () => {
  const lastId = ref<WorkspaceId | null>(load());

  /** Takes `id` as the device's last workspace. */
  function remember(id: WorkspaceId): void {
    if (lastId.value !== id) {
      lastId.value = id;
      save(id);
    }
  }

  /**
   * The workspace the studio page shows now and whether it is the anonymous session, or null before a page said: the parameters
   * panel follows it, the session included, which is never `lastId`.
   */
  const shown = ref<{ readonly id: WorkspaceId; readonly session: boolean } | null>(null);

  /** The studio page says which workspace it shows. */
  function show(id: WorkspaceId, session: boolean): void {
    if (shown.value?.id !== id || shown.value.session !== session) {
      shown.value = { id, session };
    }
  }

  /** The workspace the user kept a frame into last («Зберегти в колекцію…»), or null: the dialog opens on it, not on the one shown. */
  const keptId = ref<WorkspaceId | null>(null);

  /** The workspace just made whose settings popover waits to open (name selected); the panel that shows it takes the request. */
  const settingsAsked = ref<WorkspaceId | null>(null);

  /** Asks the panel of `id` to open its settings popover. */
  function askSettings(id: WorkspaceId): void {
    settingsAsked.value = id;
  }

  /** Takes the request for `id`: true once, when it was asked. */
  function takeSettings(id: WorkspaceId): boolean {
    const asked = settingsAsked.value === id;
    if (asked) {
      settingsAsked.value = null;
    }
    return asked;
  }

  return { lastId, shown, show, keptId, remember, askSettings, takeSettings };
});
