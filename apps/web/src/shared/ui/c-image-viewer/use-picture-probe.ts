import { onScopeDispose, ref, watch } from 'vue';

import type { Size } from '../c-image-stage/zoom.ts';
import type { Ref } from 'vue';

/** What `usePictureProbe` knows of one URL. */
export interface PictureProbe {
  /** The picture's own pixel size once the browser has loaded it, `undefined` before (and while there is no URL). */
  size: Readonly<Ref<Size | undefined>>;
  /** The URL could not be loaded as a picture. */
  failed: Readonly<Ref<boolean>>;
}

/**
 * Asks the browser for a picture's pixel size without drawing it: the viewer cannot place a picture before
 * it knows the picture's size, and the stand-in (a card tile's `currentSrc`) is there long before the original. It
 * loads `url()` in an `Image` that is never attached; the answer is the browser's, so a URL the page already holds
 * (a stand-in) answers at once, and the same URL drawn later by the stage costs no second download. A new URL forgets
 * the old answer; an answer that arrives for a URL that has since changed is ignored. `undefined` or an empty URL
 * asks nothing.
 */
export function usePictureProbe(url: () => string | undefined): PictureProbe {
  const size = ref<Size | undefined>();
  const failed = ref(false);
  let image: HTMLImageElement | undefined;

  function release(): void {
    if (image !== undefined) {
      image.onload = null;
      image.onerror = null;
      image = undefined;
    }
  }

  watch(
    url,
    (next) => {
      release();
      size.value = undefined;
      failed.value = false;
      if (next === undefined || next === '') {
        return;
      }
      const probe = new Image();
      image = probe;
      probe.onload = () => {
        if (image === probe) {
          // a picture with no pixels is as good as a broken one
          if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
            size.value = { width: probe.naturalWidth, height: probe.naturalHeight };
          } else {
            failed.value = true;
          }
        }
      };
      probe.onerror = () => {
        if (image === probe) {
          failed.value = true;
        }
      };
      probe.src = next;
    },
    { immediate: true },
  );
  onScopeDispose(release);
  return { size, failed };
}
