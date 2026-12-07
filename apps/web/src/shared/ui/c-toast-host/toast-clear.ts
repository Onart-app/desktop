/** A rectangle in viewport px (a `DOMRect` has these four). */
export interface ClearBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far the toasts move to stand clear of what is open: `dx` right, `dy` down (negative is up), in px. */
export interface ClearShift {
  dx: number;
  dy: number;
}

const NO_SHIFT: ClearShift = { dx: 0, dy: 0 };

const sum = (a: ClearShift, b: ClearShift): ClearShift => ({ dx: a.dx + b.dx, dy: a.dy + b.dy });

const moved = (box: ClearBox, by: ClearShift): ClearBox => ({
  left: box.left + by.dx,
  top: box.top + by.dy,
  right: box.right + by.dx,
  bottom: box.bottom + by.dy,
});

const overlaps = (a: ClearBox, b: ClearBox): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The shortest way round `cover` that keeps the box inside the window: above it, to its left or to its right; null when none fits. */
function aroundOne(
  box: ClearBox,
  cover: ClearBox,
  view: { width: number; height: number },
  gap: number,
): ClearShift | null {
  const ways: ClearShift[] = [];
  const up = cover.top - gap - box.bottom;
  if (box.top + up >= 0) {
    ways.push({ dx: 0, dy: up });
  }
  const left = cover.left - gap - box.right;
  if (box.left + left >= 0) {
    ways.push({ dx: left, dy: 0 });
  }
  const right = cover.right + gap - box.left;
  if (box.right + right <= view.width) {
    ways.push({ dx: right, dy: 0 });
  }
  const length = (way: ClearShift): number => Math.abs(way.dx) + Math.abs(way.dy);
  return ways.sort((a, b) => length(a) - length(b))[0] ?? null;
}

/**
 * Where the toasts stand clear of whatever is open (a popover, a sheet, a panel's foot): `toast` is the stack's box at rest and `covers` the
 * boxes it must not stand over. One rule for every screen: each cover the stack overlaps is passed by the shortest way that keeps it in
 * the window, `gap` away: a foot is cleared by standing above it (a popover that runs down to the window's foot is cleared beside it, for
 * above it there is no room). A cover with no way round leaves the stack where it is.
 */
export function toastShift(
  toast: ClearBox,
  covers: readonly ClearBox[],
  view: { width: number; height: number },
  gap: number,
): ClearShift {
  let total = NO_SHIFT;
  // a second pass: the way round one cover may lead onto another
  for (const cover of [...covers, ...covers]) {
    const box = moved(toast, total);
    const way = overlaps(box, cover) ? aroundOne(box, cover, view, gap) : null;
    if (way !== null) {
      total = sum(total, way);
    }
  }
  return total;
}
