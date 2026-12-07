import { onBeforeUnmount, watch } from 'vue';

import { PHONE_QUERY, useMediaQuery } from '../../lib/index.ts';
import { setToastSurface } from './toasts.ts';

import type { Ref } from 'vue';

/**
 * Makes the toasts stand inside the window `box` while the calling window shows (a window that covers the page), and back on the page
 * when it goes. On the phone the window is the whole screen, where the toasts keep their own place. Call it in `setup`.
 */
export function useToastSurface(box: Ref<HTMLElement | null>): void {
  const phone = useMediaQuery(PHONE_QUERY);
  watch(
    [box, phone],
    ([el, small]) => {
      setToastSurface(small ? null : el);
    },
    { immediate: true, flush: 'post' },
  );
  onBeforeUnmount(() => {
    setToastSurface(null);
  });
}
