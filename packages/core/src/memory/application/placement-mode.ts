import type { MemoryPartKey, MemoryPlacement } from '@onart/contracts';
import type { PartTable } from './table-types.ts';

// Follows the chosen place of each part (`PartTable.whereOf`): the switch is not part of it, so a flip never re-places anything.

/** Follows a change of a part's chosen place, and of its group's switch, on the parts the table holds. */
export interface ModeFollower {
  /** Notes the chosen place of each part the table knows, so a later change is told from a first sight; forgets the parts that left. */
  seed(): void;
  /**
   * A setting changed: a part whose chosen place changed since it was last seen takes it as its placement, and every part reads
   * its group's switch afresh. Nothing moves, loads or unloads: the placement settles at the next job's end (`restore`), or when
   * the studio moves the part for room. A part with no placement (absent, not parked) takes none: it will be placed by its next
   * load.
   */
  follow(): void;
}

/** The follower over a table: it keeps the last chosen place it saw per part. */
export const makeModeFollower = (table: PartTable): ModeFollower => {
  const seen = new Map<MemoryPartKey, MemoryPlacement>();
  return {
    seed: () => {
      for (const key of [...seen.keys()]) {
        if (table.get(key) === undefined) {
          seen.delete(key);
        }
      }
      for (const part of table.all()) {
        if (!seen.has(part.key)) {
          seen.set(part.key, table.whereOf(part));
        }
      }
    },
    follow: () => {
      for (const part of table.all()) {
        const now = table.whereOf(part);
        const before = seen.get(part.key);
        seen.set(part.key, now);
        part.auto = table.autoOf(part);
        if (before !== undefined && before !== now) {
          table.setRoom(part, undefined); // the refusal was of the old place
          if (part.placement !== null) {
            table.setPlacement(part, now);
          }
        }
      }
    },
  };
};
