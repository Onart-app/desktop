/** How long the pointer rests on an item before the hover preview starts, in ms: a pass across a toolbar plays no jelly. */
export const HOVER_INTENT_MS = 90;

/** An item's box inside the control, as measured: the distance from the control's left padding edge, and the width. */
export interface ItemBox {
  left: number;
  width: number;
}

/** The floating layer's box as two insets from the control's left and right padding edges, so each edge moves on its own. */
export interface LayerBox {
  left: number;
  right: number;
}

/** The layer's box for the lit run `[first, last]` (item indexes) of items laid out in a control `width` wide; null without a run or a measured item. */
export function layerBox(
  items: readonly (ItemBox | null)[],
  run: readonly [number, number] | null,
  width: number,
): LayerBox | null {
  const first = run === null ? undefined : items[run[0]];
  const last = run === null ? undefined : items[run[1]];
  if (first === undefined || first === null || last === undefined || last === null) {
    return null;
  }
  return { left: first.left, right: width - (last.left + last.width) };
}

/**
 * The edge that leads a move from `prev` to `next`: the one that moves while the other stays, otherwise the one
 * on the side the run travels toward (its centre moves to the right → the right edge). The leading edge overshoots and
 * goes first, the trailing one follows a beat later, so the layer stretches and settles. Without a previous box the
 * layer has nothing to stretch from: the right edge.
 */
export function leadingEdge(prev: LayerBox | null, next: LayerBox): 'left' | 'right' {
  if (prev === null) {
    return 'right';
  }
  const dl = next.left - prev.left;
  const dr = prev.right - next.right;
  if (dr === 0 && dl !== 0) {
    return 'left';
  }
  if (dl === 0 && dr !== 0) {
    return 'right';
  }
  return dl + dr >= 0 ? 'right' : 'left';
}

/** How long the second layer of two runs keeps its place in the DOM while it slides back to join the first, in ms: the slide's duration with room to spare. */
export const LAYER_SETTLE_MS = 500;

/** The runs of adjacent items in a list of item indexes: `[0, 1, 3]` is `[[0, 1], [3, 3]]`. The indexes may come in any order. */
export function runsOf(indexes: readonly number[]): readonly (readonly [number, number])[] {
  const runs: [number, number][] = [];
  for (const index of [...indexes].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last !== undefined && index === last[1] + 1) {
      last[1] = index;
    } else if (last === undefined || index > last[1]) {
      runs.push([index, index]);
    }
  }
  return runs;
}

/**
 * The run the floating layer rests on and the other run, if the lit items fall in two: the layer stays at the run nearest
 * `anchor` (the item it rests at now), so a division leaves it where it is and the second layer is the one that travels.
 */
export function splitRuns(
  runs: readonly (readonly [number, number])[],
  anchor: number,
): {
  main: readonly [number, number] | null;
  other: readonly [number, number] | null;
} {
  const main = runs.reduce<readonly [number, number] | null>(
    (best, run) =>
      best === null || Math.abs(run[0] - anchor) < Math.abs(best[0] - anchor) ? run : best,
    null,
  );
  return { main, other: runs.find((run) => run !== main) ?? null };
}
