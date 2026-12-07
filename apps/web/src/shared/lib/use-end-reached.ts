import { onBeforeUnmount, watch } from 'vue';

import type { Ref } from 'vue';

/** How far below the view the end marker already counts as reached, so the next page is there before the reader is: about one screen. */
const MARGIN = '600px';

/**
 * The nearest ancestor that scrolls (`overflow-y` auto or scroll), or null for the page itself. An observer's `rootMargin` widens
 * only its root, and a target inside a scroller is clipped by that scroller first, so the margin has to belong to the scroller.
 */
function scrollParentOf(element: HTMLElement): HTMLElement | null {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return at;
    }
  }
  return null;
}

/**
 * Calls `reached` whenever `target` (a marker at the end of a list) is in view or within about a screen of it (`MARGIN`) of its
 * scrolling ancestor. Asking again after every change of `settle` (the rows count, the loading flag) re-observes it: an observer
 * reports only changes, so a marker that is still in view after a page arrived would otherwise stay quiet. Nothing happens without
 * `IntersectionObserver`. The call log of «Агент» and the «Асистент» list page by it; neither draws a «Ще» button.
 */
export function useEndReached(
  target: Ref<HTMLElement | null>,
  settle: () => unknown,
  reached: () => void,
): void {
  if (typeof IntersectionObserver === 'undefined') {
    return;
  }
  let observer: IntersectionObserver | undefined;
  const stop = (): void => {
    observer?.disconnect();
    observer = undefined;
  };
  watch(
    [target, settle],
    () => {
      stop();
      const marker = target.value;
      if (marker === null) {
        return;
      }
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            reached();
          }
        },
        { root: scrollParentOf(marker), rootMargin: `0px 0px ${MARGIN} 0px` },
      );
      observer.observe(marker);
    },
    { flush: 'post', immediate: true },
  );
  onBeforeUnmount(stop);
}
