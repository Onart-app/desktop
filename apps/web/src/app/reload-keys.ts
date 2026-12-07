import { onBeforeUnmount, onMounted } from 'vue';

import { shortcutOf } from '../shared/lib/index.ts';

/** The part of a keyboard event the reload keys read. */
export interface ReloadKeyEvent {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Whether a press is Ctrl+R or F5, the page's reload (the app window has no Electron menu to carry the
 * accelerators any more, so the page takes them itself). By the physical key, so the Ukrainian layout works; with no
 * other modifier (Ctrl+Shift+R and Ctrl+F5 are the browser's hard reload and stay its own).
 */
export function isReloadKey(event: ReloadKeyEvent): boolean {
  return !event.metaKey && shortcutOf(event, 'app') !== null;
}

/**
 * Ctrl+R and F5 reload the page from the page itself (`location.reload`), in the browser and in the app window
 * alike, in a field too, and while a dialog is open. A held key reloads once; a key another handler took (`defaultPrevented`)
 * is left alone. The root calls it once. `reload` is `location.reload` unless a test gives its own.
 */
export function useReloadKeys(
  reload: () => void = () => {
    window.location.reload();
  },
): void {
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.repeat || !isReloadKey(event)) {
      return;
    }
    event.preventDefault();
    reload();
  };
  onMounted(() => {
    window.addEventListener('keydown', onKeydown);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
  });
}
