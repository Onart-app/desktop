import type { FrameId } from '@onart/contracts';

/**
 * The frames ← / → step through while `id` is open: the gallery's order when it holds the open frame's place; else `kept`, the
 * order the gallery had when it last held it, so a frame the user dislikes (it leaves the default view) stays open and the arrows go
 * on from where it stood; else none. A version that is not its card's main stands where its card does:
 * `main` is the card's main version, the frame the gallery lists (default: `id` itself, a main or a frame whose card is not known yet).
 */
export function stepOrder(
  live: readonly FrameId[],
  kept: readonly FrameId[],
  id: FrameId | null,
  main: FrameId | null = id,
): readonly FrameId[] {
  const place = main ?? id;
  if (place === null) {
    return [];
  }
  if (live.includes(place)) {
    return live;
  }
  return kept.includes(place) ? kept : [];
}
