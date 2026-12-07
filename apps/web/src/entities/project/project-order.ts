import type { ProjectEntry, ProjectId, ProjectOrderInput } from '@onart/contracts';

/** A place in the panel: a section and an index among that section's rows without the project being dragged. */
export interface Slot {
  /** The section: «Закріплені» (`true`) or «Колекції». */
  pinned: boolean;
  /** How many of the section's other rows stand above the place. */
  index: number;
}

/** A row of the panel as it stands: its project, its section and the middle of it, measured in the list's own coordinates. */
export interface RowSpot {
  id: ProjectId;
  pinned: boolean;
  middle: number;
}

/**
 * The place under the pointer at `y` while project `dragged` is dragged: the section is «Закріплені» above `boundary` (where the
 * second section begins) and «Колекції» below it; the index counts the section's other rows whose middle is above the pointer.
 */
export function slotAt(
  rows: readonly RowSpot[],
  boundary: number,
  y: number,
  dragged: ProjectId,
): Slot {
  const pinned = y < boundary;
  const index = rows.filter(
    (row) => row.id !== dragged && row.pinned === pinned && row.middle < y,
  ).length;
  return { pinned, index };
}

/** What the pointer at one height means for a project drag: the place the row stands in, and whether the pointer aims at the pin. */
export interface Aim {
  slot: Slot;
  /**
   * The pointer is above the first row of a list with no pins: the drop pins the project first. The row stands in the first
   * place of «Колекції» meanwhile, so the list holds still; the pin is made at the drop.
   */
  pin: boolean;
}

/** The place a release lands in: where the row stands, or first in «Закріплені» when the pointer aims at the pin. */
export function dropSlot({ slot, pin }: Aim): Slot {
  return pin ? { pinned: true, index: 0 } : slot;
}

/**
 * `slotAt` for a drag in a list that may have no pins (`hasPins` false). Without pins every place is in «Колекції», so the row
 * stands there and a drop on the first row puts the project first and unpinned; above the first row (`y` under `boundary`, where it
 * begins) the place is the same first one, and the answer only says the pointer aims at the pin (`pin`). Back under `boundary` the
 * aim ends: nothing is latched.
 */
export function aimAt(
  { rows, boundary }: { rows: readonly RowSpot[]; boundary: number },
  y: number,
  dragged: ProjectId,
  hasPins: boolean,
): Aim {
  if (hasPins) {
    return { slot: slotAt(rows, boundary, y, dragged), pin: false };
  }
  if (y < boundary) {
    return { slot: { pinned: false, index: 0 }, pin: true };
  }
  return { slot: slotAt(rows, Number.NEGATIVE_INFINITY, y, dragged), pin: false };
}

/** Whether `entry` is in «Закріплені». */
const isPinned = (entry: Pick<ProjectEntry, 'pinnedAt'>): boolean => entry.pinnedAt !== undefined;

/**
 * `entries` (the panel's order: the pinned, then the rest) with project `id` put at `slot`: dragged into «Закріплені» it is pinned
 * there, dragged out of it unpinned; the other rows keep their order. The pin time of a dragged project is only a mark here
 * (the studio gives the real one), so the panel's sections follow the drag at once.
 */
export function placeProject(
  entries: readonly ProjectEntry[],
  id: ProjectId,
  { pinned, index }: Slot,
): ProjectEntry[] {
  const moving = entries.find((entry) => entry.id === id);
  if (moving === undefined) {
    return [...entries];
  }
  const rest = entries.filter((entry) => entry.id !== id);
  const mark: ProjectEntry = { ...moving };
  if (pinned) {
    mark.pinnedAt = moving.pinnedAt ?? moving.createdAt;
  } else {
    delete mark.pinnedAt;
  }
  const into = rest.filter((entry) => isPinned(entry) === pinned);
  const other = rest.filter((entry) => isPinned(entry) !== pinned);
  const section = [...into.slice(0, index), mark, ...into.slice(index)];
  return pinned ? [...section, ...other] : [...other, ...section];
}

/**
 * The call that makes `after` (`placeProject`'s result) the order: project `id` right before the row that now follows it in its
 * section, else right after the one before it, else first. Undefined when `before` and `after` are the same order with the same
 * pins (dropped where it was picked up).
 */
export function orderCall(
  before: readonly ProjectEntry[],
  after: readonly ProjectEntry[],
  id: ProjectId,
): ProjectOrderInput | undefined {
  const entry = after.find((one) => one.id === id);
  if (entry === undefined) {
    return undefined;
  }
  const pinned = isPinned(entry);
  const key = (rows: readonly ProjectEntry[]): string =>
    rows.map((one) => `${one.id}${isPinned(one) ? '*' : ''}`).join(' ');
  if (key(before) === key(after)) {
    return undefined;
  }
  const section = after.filter((one) => isPinned(one) === pinned);
  const at = section.findIndex((one) => one.id === id);
  const next = section[at + 1];
  const previous = section[at - 1];
  if (next !== undefined) {
    return { id, pinned, before: next.id };
  }
  return previous === undefined ? { id, pinned, to: 'first' } : { id, pinned, after: previous.id };
}

/**
 * The call that undoes putting project `id` first or last in its section of `entries` (the panel's order): the project goes back
 * where it stood. Undefined when it stood there already or is not in `entries`.
 */
export function edgeBack(
  entries: readonly ProjectEntry[],
  id: ProjectId,
  edge: 'first' | 'last',
): ProjectOrderInput | undefined {
  const entry = entries.find((one) => one.id === id);
  if (entry === undefined) {
    return undefined;
  }
  const slot = { pinned: isPinned(entry), index: edge === 'first' ? 0 : entries.length };
  return orderCall(placeProject(entries, id, slot), entries, id);
}

/** Whether project `id` is the first and the last row of its section in `entries` (the panel's order): the menu hides the placing rows that would do nothing. */
export function edgesOf(
  entries: readonly ProjectEntry[],
  id: ProjectId | undefined,
): { atFirst: boolean; atLast: boolean } {
  const entry = entries.find((one) => one.id === id);
  if (entry === undefined) {
    return { atFirst: false, atLast: false };
  }
  const section = entries.filter((one) => isPinned(one) === isPinned(entry));
  return { atFirst: section[0]?.id === id, atLast: section.at(-1)?.id === id };
}
