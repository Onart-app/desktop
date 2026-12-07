import type { AreaSides, DrawBox } from '@onart/contracts';

/**
 * The box an engine draws for a frame of exact `size` on a model whose grid is `grid`: the smallest grid-aligned size that
 * covers it, and the frame's place in it (centred; an odd excess leaves the extra row or column at the bottom or the right).
 * 1920 × 1080 on a grid of 16 is drawn at 1920 × 1088, 4 px off the top and the bottom. `undefined` when both sides are on the
 * grid already: the engine draws the frame itself. Pure.
 */
export function drawBox(size: AreaSides, grid: number): DrawBox | undefined {
  const width = Math.ceil(size.width / grid) * grid;
  const height = Math.ceil(size.height / grid) * grid;
  if (width === size.width && height === size.height) {
    return undefined;
  }
  return {
    width,
    height,
    left: Math.floor((width - size.width) / 2),
    top: Math.floor((height - size.height) / 2),
  };
}
