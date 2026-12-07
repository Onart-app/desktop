import { onBeforeUnmount, watch } from 'vue';

import { zoomsByWheel } from '../../shared/lib/index.ts';
import { wheelRoute } from './preview-wheel.ts';

import type { Ref } from 'vue';

/** What a wheel event asks of the stage that takes it. */
interface Wheelable {
  wheel: (event: WheelEvent) => void;
}

/** What the wheel guard reads of the viewer. */
export interface PreviewWheelSource {
  /** The viewer is open. */
  open: () => boolean;
  phone: Readonly<Ref<boolean>>;
  comparing: Readonly<Ref<boolean>>;
  /** The desktop stage. */
  stage: Readonly<Ref<Wheelable | null>>;
  /** The phone's single-frame view. */
  phoneView: Readonly<Ref<Wheelable | null>>;
  /** The crop tool takes the Alt+wheel over the stage for the picture under its frame: whether it did. */
  scalePicture?: (event: WheelEvent) => boolean;
}

const WHEEL_OPTIONS = { passive: false, capture: true } as const;

/**
 * Nothing the wheel does reaches the gallery behind, so while the viewer is open the listener is on the window in the capture phase,
 * and non-passive: the menu and the delete question are teleported out of the dialog. See `wheelRoute` for what is left to the browser.
 */
export function usePreviewWheel({
  open,
  phone,
  comparing,
  stage,
  phoneView,
  scalePicture,
}: PreviewWheelSource) {
  function onWheel(event: WheelEvent): void {
    const route = wheelRoute(event.target, zoomsByWheel(event));
    if (route === 'leave') {
      return;
    }
    event.preventDefault();
    if (route === 'stage' && scalePicture?.(event) === true) {
      return;
    }
    if (route === 'stage') {
      (phone.value && !comparing.value ? phoneView : stage).value?.wheel(event);
    }
  }

  watch(
    open,
    (isOpen) => {
      if (isOpen) {
        window.addEventListener('wheel', onWheel, WHEEL_OPTIONS);
      } else {
        window.removeEventListener('wheel', onWheel, WHEEL_OPTIONS);
      }
    },
    { immediate: true },
  );
  onBeforeUnmount(() => {
    window.removeEventListener('wheel', onWheel, WHEEL_OPTIONS);
  });
}
