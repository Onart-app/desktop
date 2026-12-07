import { usePan } from './use-pan.ts';
import { panBy } from './zoom.ts';

import type { Scene, Zoom } from './zoom.ts';
import type { Ref } from 'vue';

/** What the zoom's pan reads of the zoom and moves. */
export interface ZoomPanEnv {
  /** The picture's place, which a drag moves. */
  zoom: Ref<Zoom>;
  /** The picture and the view, or `undefined` while there is nothing to move. */
  scene: () => Scene | undefined;
  /** The layer flags a drag raises. */
  flags: { hold: (on: boolean) => void; touch: () => void };
}

/**
 * The zoom's drag (`usePan`) on the picture's place: it moves the picture, and Esc or a right click puts it back where it stood when
 * the drag began. `moved` tells whether a drag moved the picture since the last `rearm` (a Space tap is told from a Space hold with it).
 */
export function useZoomPan({ zoom, scene, flags }: ZoomPanEnv) {
  let moved = false;
  let from = zoom.value;
  const pan = usePan({
    started: () => {
      moved = true;
      from = zoom.value;
      flags.hold(true);
    },
    by: (delta) => {
      const at = scene();
      if (at !== undefined) {
        zoom.value = panBy(zoom.value, delta, at.image, at.view);
        flags.touch();
      }
    },
    ended: (cancelled) => {
      if (cancelled) {
        zoom.value = from;
        flags.touch();
      }
      flags.hold(false);
    },
  });
  return {
    pan,
    moved: (): boolean => moved,
    rearm: (): void => {
      moved = false;
    },
  };
}
