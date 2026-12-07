import { blockPlaced } from '@onart/contracts';

import type { OrderStep } from '../../features/frame-actions/index.ts';
import type { FrameEntry, GalleryEntry, GallerySection } from './sections.ts';
import type { FrameId, FramesOrderInput } from '@onart/contracts';

/** How long the pointer rests over a tile with frames carried before the reorder starts, in ms. */
export const REORDER_HOLD = 1000;

/** How far the pointer moves from where a place was taken before another place may replace it, in px: the parted tiles never flip it back. */
export const PLACE_HOLD_DISTANCE = 24;

/** Whether the pointer at `now` is still within {@link PLACE_HOLD_DISTANCE} of `settledAt`, where the block's place was last taken. */
export function holdsPlace(
  settledAt: { x: number; y: number } | null,
  now: { x: number; y: number } | null,
): boolean {
  return (
    settledAt !== null &&
    now !== null &&
    Math.hypot(now.x - settledAt.x, now.y - settledAt.y) < PLACE_HOLD_DISTANCE
  );
}

/** Which side of its anchor the carried block lands on: `before` is the left (earlier in the gallery), `after` the right. */
export type Side = 'before' | 'after';

/** Where the carried block would land: next to the tile with `anchorKey`, in the section `sectionKey`. */
export interface Place {
  sectionKey: string;
  anchorKey: string;
  side: Side;
}

/** The side of a tile (`left`, `width`) the pointer at `x` is on: its left half puts the block before it, its right half after. */
export function sideOf(x: number, left: number, width: number): Side {
  return x < left + width / 2 ? 'before' : 'after';
}

const isFrame = (entry: GalleryEntry): entry is FrameEntry => entry.kind === 'frame';

/**
 * Whether the frames of a section have an order of their own to change: the plain gallery's section and a
 * request's group do; an upload's group and a note (which has no frames) do not.
 */
function isOrderable(section: GallerySection): boolean {
  return section.upload === undefined;
}

/** Whether any of the `selected` frames sits in a section whose frames have an order to change: the menu hides «На початок» / «У кінець» otherwise. */
export function canOrderAny(
  sections: readonly GallerySection[],
  selected: ReadonlySet<FrameId>,
): boolean {
  return sections.some((section) => isOrderable(section) && blockOf(section, selected).length > 0);
}

/** The section that holds the tile with `entryKey`, or undefined. */
function sectionOfTile(
  sections: readonly GallerySection[],
  entryKey: string,
): GallerySection | undefined {
  return sections.find((section) => section.entries.some((entry) => entry.key === entryKey));
}

/** The frame ids of `section` in display order. */
const framesOf = (section: GallerySection): FrameId[] =>
  section.entries.filter(isFrame).map((entry) => entry.id);

/** The frames of `section` that are among the `carried` ones, in the section's order: the block a reorder there moves. */
function blockOf(section: GallerySection, carried: ReadonlySet<FrameId>): FrameEntry[] {
  return section.entries.filter(isFrame).filter((entry) => carried.has(entry.id));
}

/** A tile under the pointer: its key and its box along the row, in the pointer's coordinates. */
export interface TileHit {
  key: string;
  left: number;
  width: number;
}

/** A tile under the pointer and where the pointer is, `x`. */
interface PointedTile extends TileHit {
  x: number;
}

/**
 * Where the block would land when the pointer (`over.x`) is on the tile `over`: the tile's left or right half. Undefined when the
 * tile is no place for it: a pending stack, a carried frame (the block cannot land next to itself), a section
 * of an upload, or a section other than the one the drag began in (`grabbedKey`) — a request's frames reorder inside their group.
 */
export function placeOver(
  sections: readonly GallerySection[],
  carried: ReadonlySet<FrameId>,
  grabbedKey: string,
  over: PointedTile,
): Place | undefined {
  const section = sectionOfTile(sections, over.key);
  const entry = section?.entries.find((one) => one.key === over.key);
  if (
    section === undefined ||
    entry === undefined ||
    !isFrame(entry) ||
    carried.has(entry.id) ||
    !isOrderable(section) ||
    sectionOfTile(sections, grabbedKey)?.key !== section.key
  ) {
    return undefined;
  }
  return {
    sectionKey: section.key,
    anchorKey: over.key,
    side: sideOf(over.x, over.left, over.width),
  };
}

/** `section` with its block (the carried frames in it) moved next to the anchor; the section as it is when the anchor is not in it. */
function moveBlock(
  section: GallerySection,
  carried: ReadonlySet<FrameId>,
  place: Place,
): GallerySection {
  const placement =
    place.side === 'before' ? { before: place.anchorKey } : { after: place.anchorKey };
  return {
    ...section,
    entries: blockPlaced(
      section.entries,
      (entry) => isFrame(entry) && carried.has(entry.id),
      placement,
      (entry) => entry.key,
    ),
  };
}

/**
 * The sections as they look with the carried block put at `place`: the block's frames of that section, in the order they have,
 * next to the anchor; every other section and every pending tile stays as it is. The carried frames of other sections do not move.
 */
export function placed(
  sections: readonly GallerySection[],
  carried: ReadonlySet<FrameId>,
  place: Place,
): GallerySection[] {
  return sections.map((section) =>
    section.key === place.sectionKey ? moveBlock(section, carried, place) : section,
  );
}

/**
 * The sections of the moment the carry began, with the entries the studio has now: the snapshot keeps the order and the
 * sections (a new frame, a pending stack or a refetch never shifts a tile under the pointer), a tile that is still listed
 * is the live one (its vote, its progress), one that is gone stays as it was.
 */
export function frozen(
  snapshot: readonly GallerySection[],
  live: readonly GallerySection[],
): GallerySection[] {
  const now = new Map(
    live.flatMap((section) => section.entries).map((entry) => [entry.key, entry]),
  );
  return snapshot.map((section) => ({
    ...section,
    entries: section.entries.map((entry) => now.get(entry.key) ?? entry),
  }));
}

/**
 * The frozen sections with the entries a page the user scrolled to has added since: those that follow the snapshot's last entry the live flow still has, in the
 * live order (older frames at the end of the flow), each in its own section or in a new one after the last. A frame that arrives
 * elsewhere (a new one on top) is not taken, so nothing under the pointer shifts. The snapshot itself (the same array) when nothing follows.
 */
export function grown(
  snapshot: GallerySection[],
  live: readonly GallerySection[],
): GallerySection[] {
  const seen = new Set(snapshot.flatMap((section) => section.entries.map((entry) => entry.key)));
  const flat = live.flatMap((section) => section.entries.map((entry) => ({ section, entry })));
  // the last entry of the snapshot the live flow still has (the very last one may be gone: a delete)
  const from = flat.findLastIndex((one) => seen.has(one.entry.key));
  const fresh = from < 0 ? [] : flat.slice(from + 1).filter((one) => !seen.has(one.entry.key));
  if (fresh.length === 0) {
    return snapshot;
  }
  const next = snapshot.map((section) => ({ ...section }));
  for (const { section, entry } of fresh) {
    const own = next.find((one) => one.key === section.key);
    if (own === undefined) {
      next.push({ ...section, entries: [entry] });
    } else {
      own.entries = [...own.entries, entry];
    }
  }
  return next;
}

/**
 * The call that puts the carried block at `place`, or undefined when the block is there already (a no-op is no call). The
 * block is the carried frames of the anchor's section; the anchor is a tile of the section that is not in it.
 */
export function orderCall(
  sections: readonly GallerySection[],
  carried: ReadonlySet<FrameId>,
  place: Place,
): FramesOrderInput | undefined {
  const section = sections.find((one) => one.key === place.sectionKey);
  const anchor = section?.entries.find((entry) => entry.key === place.anchorKey);
  if (section === undefined || anchor === undefined || !isFrame(anchor)) {
    return undefined;
  }
  const block = blockOf(section, carried);
  const after = moveBlock(section, carried, place);
  const ids = (one: GallerySection): string => one.entries.map((entry) => entry.key).join('\n');
  if (block.length === 0 || ids(after) === ids(section)) {
    return undefined;
  }
  const frameIds = block.map((entry) => entry.id);
  return place.side === 'before' ? { frameIds, before: anchor.id } : { frameIds, after: anchor.id };
}

/** Whether the selected frames of `section` stand at its `edge` already (none selected counts as standing). */
function standsAtEdge(
  section: GallerySection,
  selected: ReadonlySet<FrameId>,
  edge: 'first' | 'last',
): boolean {
  const frames = section.entries.filter(isFrame);
  const size = blockOf(section, selected).length;
  const standing = edge === 'first' ? frames.slice(0, size) : frames.slice(frames.length - size);
  return standing.every((entry) => selected.has(entry.id));
}

/** Whether every section's selected frames stand at its `edge`: the plain gallery's «На початок» / «У кінець» would change nothing among the frames drawn. */
export function atEdge(
  sections: readonly GallerySection[],
  selected: ReadonlySet<FrameId>,
  edge: 'first' | 'last',
): boolean {
  return sections.every((section) => standsAtEdge(section, selected, edge));
}

/**
 * «На початок» / «У кінець» (`edge` `first` / `last`) in the grouped gallery: one call per group that holds
 * selected frames, the block going before the group's first frame or after its last one (the frames not in the block). A group
 * whose block is there already, or that holds nothing else, makes no call. The plain gallery needs none of this: its call is
 * `{ frameIds, to: edge }`.
 */
export function edgeCalls(
  sections: readonly GallerySection[],
  selected: ReadonlySet<FrameId>,
  edge: 'first' | 'last',
): OrderStep[] {
  return sections.filter(isOrderable).flatMap((section): OrderStep[] => {
    const block = blockOf(section, selected);
    const rest = section.entries.filter(isFrame).filter((entry) => !selected.has(entry.id));
    const anchor = edge === 'first' ? rest[0] : rest.at(-1);
    if (block.length === 0 || anchor === undefined || standsAtEdge(section, selected, edge)) {
      return [];
    }
    const frameIds = block.map((entry) => entry.id);
    const call =
      edge === 'first' ? { frameIds, before: anchor.id } : { frameIds, after: anchor.id };
    return [{ call, was: framesOf(section) }];
  });
}

/** The frame ids of the section with key `sectionKey`, in display order: what «Скасувати» of an order there puts back. */
export function framesIn(sections: readonly GallerySection[], sectionKey: string): FrameId[] {
  const section = sections.find((one) => one.key === sectionKey);
  return section === undefined ? [] : framesOf(section);
}
