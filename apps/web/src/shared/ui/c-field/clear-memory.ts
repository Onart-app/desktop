import { newestDone, nextRedo } from '../../lib/index.ts';

import type { ActDirection, ActEntry } from '../../lib/index.ts';

/**
 * What a field remembers of its last × until the user types or leaves: `own` is the id of the row the field made for
 * it; a field whose owner records the act itself (`clear-row="false"`) has none and remembers `seen`, the ids of the rows that stood
 * when the × was pressed, so the owner's row is the first one not among them (its record may cut the grey rows, so no one row marks the place).
 */
export type ClearMemory = { readonly own: string } | { readonly seen: ReadonlySet<string> };

/** The row a × left in `rows`: the field's own, or the first row recorded since; undefined when none stands. */
export function clearedRow(rows: readonly ActEntry[], memory: ClearMemory): ActEntry | undefined {
  return 'own' in memory
    ? rows.find((row) => row.id === memory.own)
    : rows.find((row) => !memory.seen.has(row.id));
}

/**
 * Whether Ctrl+Z (`undo`) or Ctrl+Shift+Z / Ctrl+Y (`redo`) in the field belongs to the journal: the row of the × is the boundary
 * for an `undo`, the next row to come back for a `redo`. In any other case the key stays the browser's.
 */
export function takesKey(
  direction: ActDirection,
  rows: readonly ActEntry[],
  row: ActEntry,
  now: number,
): boolean {
  const target = direction === 'undo' ? newestDone(rows, now) : nextRedo(rows);
  return target?.id === row.id;
}
