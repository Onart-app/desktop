import type { MemoryCause, MemoryPartKey, MemoryPlace, ResidencyState } from '@onart/contracts';

/**
 * One part's state as the memory service holds it: the state word, where it sits, the cause of its last change
 * and the error of its last failed load or move.
 */
export interface Residency {
  readonly key: MemoryPartKey;
  readonly state: ResidencyState;
  readonly place: MemoryPlace | null;
  readonly cause: MemoryCause | undefined;
  readonly error:
    { readonly code: string; readonly message: string; readonly note?: string } | undefined;
}

/** A part that no act has touched: absent, with no cause and no error. */
export const absentResidency = (key: MemoryPartKey): Residency => ({
  key,
  state: 'absent',
  place: null,
  cause: undefined,
  error: undefined,
});

/**
 * The part after a change: its new state, place and cause, and the error of a failure (none otherwise). The cause object
 * is kept as given, so an agent's name (`by`) reaches every row and ring entry that the change writes.
 */
export const moveResidency = (
  from: Residency,
  to: ResidencyState,
  change: {
    readonly place: MemoryPlace | null;
    readonly cause: MemoryCause;
    readonly error?: { readonly code: string; readonly message: string; readonly note?: string };
  },
): Residency => ({
  key: from.key,
  state: to,
  place: change.place,
  cause: change.cause,
  error: change.error,
});
