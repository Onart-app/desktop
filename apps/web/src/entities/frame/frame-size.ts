/** The side that reads as «1K»: a whole multiple of it reads «2K», «4K». */
const K_SIDE = 1024;

/** Whether `side` is a whole multiple of 1024 pixels. */
function isWholeK(side: number): boolean {
  return side > 0 && side % K_SIDE === 0;
}

/** One side of a size as a tile says it: a whole multiple of 1024 reads «1K», «2K», «4K»; any other side its digits. */
function sideLabel(side: number): string {
  return isWholeK(side) ? `${String(side / K_SIDE)}K` : String(side);
}

/** The longer side of a size in pixels: the one place that picks it, for a badge, an upscale's target and its menu. */
export function longSideOf(size: { width: number; height: number }): number {
  return Math.max(size.width, size.height);
}

/** The long side of a size, as `sideLabel` says it: the one number a badge shows. */
export function longSideLabel(size: { width: number; height: number }): string {
  return sideLabel(longSideOf(size));
}

/**
 * A size as the tile says it under the pointer: one side for a square picture, else both sides (`×`), each in whole 1024s («2K×1K»)
 * only when both are, else both in digits («1024×1536»).
 */
export function pairLabel(size: { width: number; height: number }): string {
  const { width, height } = size;
  if (width === height) {
    return sideLabel(width);
  }
  return isWholeK(width) && isWholeK(height)
    ? `${sideLabel(width)}×${sideLabel(height)}`
    : `${String(width)}×${String(height)}`;
}
