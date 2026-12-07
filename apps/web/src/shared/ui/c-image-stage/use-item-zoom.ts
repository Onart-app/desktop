import { watch } from 'vue';

import { useZoom } from './use-zoom.ts';

import type { ZoomState } from './use-zoom.ts';
import type { Size } from './zoom.ts';
import type { Ref } from 'vue';

/**
 * `useZoom` for a viewer that shows one item at a time (the stage and the light viewer's phone form): a new
 * `itemKey` carries the zoom over to a same-sized neighbour, else fits (`zoom.step()`); `provisional` holds the zoom at
 * fit while `size` is only the stand-in's, and when it goes false the picture is fitted again to the real size (the
 * aspect is the stand-in's, so nothing jumps). `item.mirror`: the comparison's second pane; `item.tool`: the owner's
 * tool has the left button and a single finger (see `useZoom`).
 */
export function useItemZoom(
  view: Ref<HTMLElement | null>,
  corners: Ref<readonly (HTMLElement | null)[]>,
  size: Ref<Size | undefined>,
  item: {
    key: () => string;
    provisional: Ref<boolean>;
    mirror?: Readonly<Ref<HTMLElement | null>> | undefined;
    tool?: Readonly<Ref<boolean>> | undefined;
  },
): ZoomState {
  const zoom = useZoom(view, corners, size, {
    locked: item.provisional,
    mirror: item.mirror,
    tool: item.tool,
  });
  watch(item.key, () => {
    zoom.step();
  });
  watch(item.provisional, (now, before) => {
    if (before && !now) {
      zoom.step();
    }
  });
  return zoom;
}
