import { onScopeDispose, watch } from 'vue';

import { captureShellBridge } from '../../shared/lib/index.ts';

import type { Ref } from 'vue';

/**
 * Tells the Electron shell whether this window now shows what must not be captured: the anonymous session's workspace. The shell then hides
 * the window from screenshots, recordings and screen sharing, and shows it again for any other workspace, also while the session lives. The
 * state is said at once when this runs (a page that mounts on the session says so before its frames render) and synchronously at every
 * change (`flush: 'sync'`, so the shell has set it before the render that brings the frames in), and «not shown» is said when the caller goes
 * (the page leaves for another). With no `shown` it says «not shown» once, which is what a page that has no workspace on screen is.
 * Where there is no shell (a browser tab, the phone) nothing happens: such a window cannot be protected.
 */
export function useCaptureGuard(shown?: Readonly<Ref<boolean>>): void {
  const bridge = captureShellBridge();
  if (bridge === undefined) {
    return;
  }
  if (shown === undefined) {
    bridge.setCaptureGuard(false);
    return;
  }
  watch(
    shown,
    (on) => {
      bridge.setCaptureGuard(on);
    },
    { immediate: true, flush: 'sync' },
  );
  onScopeDispose(() => {
    bridge.setCaptureGuard(false);
  });
}
