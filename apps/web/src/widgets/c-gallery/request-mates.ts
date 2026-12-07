import type { FrameId } from '@onart/contracts';
import type { GallerySection } from './sections.ts';

/**
 * The other frames of the request that made the one frame in `ids`: the finished frames of the group that holds it, in the grouped
 * gallery (a plain gallery has no request to speak of, and an upload's group is no request). Empty when the frame is alone, not on
 * screen, or `ids` is not exactly one frame.
 */
export function requestMates(
  sections: readonly GallerySection[],
  ids: readonly FrameId[],
): FrameId[] {
  const [id] = ids;
  for (const section of sections) {
    if (section.turn === undefined || id === undefined || ids.length > 1) {
      continue;
    }
    const frames = section.entries.flatMap((entry) => (entry.kind === 'frame' ? [entry.id] : []));
    if (frames.includes(id)) {
      return frames.filter((one) => one !== id);
    }
  }
  return [];
}
