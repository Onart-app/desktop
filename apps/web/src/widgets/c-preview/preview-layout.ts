const STORAGE_KEY = 'onart.preview';

/**
 * Whether the user left the preview in «На всю область» on an earlier visit. A convenience kept
 * in this browser's `localStorage` as `{ "full": true }`: storage that is missing, blocked or holds anything
 * else reads as the normal view.
 */
export function loadFullArea(): boolean {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as Record<string, unknown>).full === true
    );
  } catch {
    return false;
  }
}

/** Remembers the choice of `loadFullArea`; a storage that refuses (a private window) just forgets it. */
export function saveFullArea(full: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ full }));
  } catch {
    // private window or blocked storage: the view is simply not remembered
  }
}
