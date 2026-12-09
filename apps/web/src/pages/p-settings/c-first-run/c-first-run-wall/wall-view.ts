// What the first-run window's left page draws at a moment: where each wallpaper stands on the page. A pure function of the cover's frame
// and the page's box; the component only writes it down.
import { coverPlace } from '../../../../shared/lib/index.ts';

import type { CoverBox, CoverFrame } from '../../../../shared/lib/index.ts';

/** One wallpaper as it stands now. */
export interface WallLayerView {
  /** The wallpaper's identity while it lives (a later turn of the list shows the same wallpaper as another layer). */
  readonly order: number;
  /** Its place in the list of wallpapers. */
  readonly index: number;
  readonly opacity: number;
  /** Where it stands: an element transform about the page's middle. */
  readonly transform: string;
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/** The layers of `frame` bottom up on a page of `box`, each at a place that covers the page (`coverPlace`). */
export function wallView(frame: CoverFrame, box: CoverBox): readonly WallLayerView[] {
  return frame.layers.map((layer) => {
    const place = coverPlace(layer, box);
    return {
      order: layer.order,
      index: layer.index,
      opacity: layer.opacity,
      transform: `translate(${String(round3(place.x))}px, ${String(round3(place.y))}px) rotate(${String(round3(place.turn))}deg) scale(${String(round3(place.scale))})`,
    };
  });
}
