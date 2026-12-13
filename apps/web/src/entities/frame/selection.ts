import type { CardId, FrameId } from '@onart/contracts';

/** The gallery's selection: the chosen frames in the order they were chosen, and the anchor of a Shift range. */
export interface Selection {
  ids: readonly FrameId[];
  anchor: FrameId | null;
}

/** Nothing selected. */
export const EMPTY_SELECTION: Selection = { ids: [], anchor: null };

/** Which modifier keys were down on a click. */
export interface ClickModifiers {
  /** Ctrl, or Cmd on a Mac. */
  toggle: boolean;
  /** Shift. With `toggle` too (Ctrl+Shift) the run is added to the selection instead of replacing it. */
  range: boolean;
}

/**
 * The selection after a click on `id` (ui-controls): a plain click selects that frame alone,
 * Ctrl+click adds or removes it, Shift+click selects the run between the anchor and `id` in
 * `order` (the frames as the gallery shows them), and Ctrl+Shift+click adds that run to what is
 * selected, removing nothing (a second range after a Ctrl+click). A Shift click with no
 * usable anchor acts as a plain click, a Ctrl+Shift click as adding the frame alone. The anchor moves on
 * a plain and a Ctrl click and stays on a Shift and a Ctrl+Shift click, as in Explorer, so a range can
 * be widened or turned around.
 */
export function clickSelection(
  current: Selection,
  id: FrameId,
  modifiers: ClickModifiers,
  order: readonly FrameId[],
): Selection {
  if (modifiers.toggle && modifiers.range) {
    return addRange(current, id, order);
  }
  if (modifiers.toggle) {
    const ids = current.ids.includes(id)
      ? current.ids.filter((chosen) => chosen !== id)
      : [...current.ids, id];
    return { ids, anchor: id };
  }
  if (modifiers.range) {
    const from = current.anchor === null ? -1 : order.indexOf(current.anchor);
    const to = order.indexOf(id);
    if (from >= 0 && to >= 0) {
      return {
        ids: order.slice(Math.min(from, to), Math.max(from, to) + 1),
        anchor: current.anchor,
      };
    }
  }
  return { ids: [id], anchor: id };
}

/** Ctrl+Shift+click: the run from the anchor to `id` joins the selection; the anchor stays. */
function addRange(current: Selection, id: FrameId, order: readonly FrameId[]): Selection {
  const from = current.anchor === null ? -1 : order.indexOf(current.anchor);
  const to = order.indexOf(id);
  if (from < 0 || to < 0) {
    return { ids: current.ids.includes(id) ? current.ids : [...current.ids, id], anchor: id };
  }
  const chosen = new Set(current.ids);
  const added = order
    .slice(Math.min(from, to), Math.max(from, to) + 1)
    .filter((one) => !chosen.has(one));
  return { ids: [...current.ids, ...added], anchor: current.anchor };
}

/** A selection of exactly these frames (Ctrl+A passes the whole gallery, a head or a bar its group); the first one is the anchor. */
export function selectionOf(ids: readonly FrameId[]): Selection {
  return { ids: [...ids], anchor: ids[0] ?? null };
}

/**
 * The frames whose card shows another frame now (a new main took the tile, or a version was made main): each
 * frame of `before` that is gone from `after`, with the frame that stands for its card there. A card that is gone too, or whose
 * tile is the same frame, has no entry.
 */
export function heirsOf(
  before: ReadonlyMap<FrameId, CardId>,
  after: ReadonlyMap<FrameId, CardId>,
): Map<FrameId, FrameId> {
  const tiles = new Map<CardId, FrameId>();
  for (const [id, card] of after) {
    tiles.set(card, id);
  }
  const heirs = new Map<FrameId, FrameId>();
  for (const [id, card] of before) {
    const heir = tiles.get(card);
    if (!after.has(id) && heir !== undefined) {
      heirs.set(id, heir);
    }
  }
  return heirs;
}

/**
 * The selection without the frames `keep` does not list (frames that left the gallery drop out). A frame in `heirs` is not
 * lost: the frame that took its card's tile (`heirsOf`) stands in its place in the selection and as its anchor.
 */
export function pruneSelection(
  current: Selection,
  keep: ReadonlySet<FrameId>,
  heirs: ReadonlyMap<FrameId, FrameId> = new Map(),
): Selection {
  const heirOf = (id: FrameId): FrameId | undefined => (keep.has(id) ? id : heirs.get(id));
  const ids = [...new Set(current.ids.flatMap((id) => heirOf(id) ?? []))];
  const anchor = current.anchor === null ? null : (heirOf(current.anchor) ?? null);
  if (
    ids.length === current.ids.length &&
    ids.every((id, at) => id === current.ids[at]) &&
    anchor === current.anchor
  ) {
    return current;
  }
  return { ids, anchor };
}

/**
 * The frame that takes the place of `gone` once they leave `order`: the first frame after the first of them that stays, else the last
 * frame before it, else none (the list is empty after). Where the cursor goes when the frames under it are deleted, as the viewer
 * moves on to the next frame, else the previous one.
 */
export function heirAfterRemoval(
  order: readonly FrameId[],
  gone: ReadonlySet<FrameId>,
): FrameId | undefined {
  const first = order.findIndex((id) => gone.has(id));
  if (first < 0) {
    return undefined;
  }
  // the frames before the first one that goes stay where they are, so the survivor at the same index took its place
  const rest = order.filter((id) => !gone.has(id));
  return rest[Math.min(first, rest.length - 1)];
}

/** How many selected frames «Відкрити» compares: the menu, the selection bar and `openTarget` read it. */
export const COMPARED_FRAMES = 2;

/** What «Відкрити» opens: a frame, or two frames to compare (`against` is B). */
export interface OpenTarget {
  id: FrameId;
  /** The second frame of a comparison. */
  against?: FrameId;
  /** `id` is a gallery's frame standing for its card: the viewer opens the card on its newest version (a request that names a version leaves it out). */
  card?: true;
}

/**
 * What «Відкрити» (Space, Enter, the menu row, the bar) opens on `ids`: the first frame (as its card, `card`), or — with exactly two — a
 * comparison in which A is the frame earlier in the gallery's `order` and B the other. A frame the order does not know
 * counts last.
 */
export function openTarget(
  ids: readonly [FrameId, ...FrameId[]],
  order: readonly FrameId[],
): OpenTarget;
export function openTarget(
  ids: readonly FrameId[],
  order: readonly FrameId[],
): OpenTarget | undefined;
export function openTarget(
  ids: readonly FrameId[],
  order: readonly FrameId[],
): OpenTarget | undefined {
  const [first, second] = ids;
  if (first === undefined) {
    return undefined;
  }
  if (second === undefined || ids.length !== COMPARED_FRAMES) {
    return { id: first, card: true };
  }
  const place = (id: FrameId): number => {
    const at = order.indexOf(id);
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  return place(second) < place(first)
    ? { id: second, against: first }
    : { id: first, against: second };
}

/**
 * The frames a key acts on: the `selected` ones — except that a pointer resting on a tile outside a selection of at most one frame
 * (`hovered`) wins; with nothing selected the hovered tile is the target.
 */
export function targetsOf(
  selected: readonly FrameId[],
  hovered: FrameId | null,
): readonly FrameId[] {
  if (hovered !== null && selected.length <= 1 && !selected.includes(hovered)) {
    return [hovered];
  }
  return selected;
}
