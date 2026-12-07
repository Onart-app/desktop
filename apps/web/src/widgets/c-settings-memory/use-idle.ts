import { reactive, watch } from 'vue';

import { useDelayedCommit } from '../../shared/lib/index.ts';
import { idleAct } from './memory-view.ts';

import type { PlacePatch } from './use-places.ts';
import type { ComputedRef } from 'vue';
import type { MemorySettings } from '@onart/contracts';

/** The two idle cells of the memory section. */
type IdleCell = 'toRam' | 'out';

/** The setting each cell holds. */
const KEYS = { toRam: 'idleToRamMinutes', out: 'idleOutMinutes' } as const;

/**
 * The idle times of «Локальний рушій»: what each cell shows (the pressed time until the settings hold it) and the save of a drag.
 * `pick` takes every stop a drag crosses and shows it at once; the save follows the last move (`useDelayedCommit`): one `settings.set` and one
 * row of the history (`send`'s `label`), whose undo puts back the time before the drag, since the settings hold it until the echo. A drag that
 * comes back to the stored time sends nothing, and a move still waiting when the section closes is sent then. Call it in `setup`.
 */
export function useIdleTimes(
  stored: ComputedRef<MemorySettings | undefined>,
  send: (patch: PlacePatch, undo: () => void, label?: string) => Promise<void>,
) {
  const draft = reactive<Partial<Record<IdleCell, number | null>>>({});

  // the settings read again hold what the studio kept: a pressed time is over once the stored one matches it
  watch(stored, (next) => {
    for (const cell of Object.keys(KEYS) as IdleCell[]) {
      if (next !== undefined && draft[cell] === next[KEYS[cell]]) {
        Reflect.deleteProperty(draft, cell);
      }
    }
  });

  /** The idle time on the screen for a cell: the pressed one while it is on its way, else the setting. */
  const idle = {
    toRam: (): number | null =>
      draft.toRam === undefined ? (stored.value?.idleToRamMinutes ?? null) : draft.toRam,
    out: (): number | null =>
      draft.out === undefined ? (stored.value?.idleOutMinutes ?? null) : draft.out,
  };

  async function commit(cell: IdleCell): Promise<void> {
    const minutes = draft[cell];
    if (minutes === undefined) {
      return;
    }
    const key = KEYS[cell];
    if (minutes === stored.value?.[key]) {
      Reflect.deleteProperty(draft, cell);
      return;
    }
    await send(
      { memory: { [key]: minutes } },
      () => {
        Reflect.deleteProperty(draft, cell);
      },
      idleAct(cell, minutes),
    );
  }
  const delayed = useDelayedCommit(commit);

  /** An idle move (the cell bounds a typed time by the other cell, `idleRange`): shown at once, saved after the drag. */
  function pick(cell: IdleCell, minutes: number | null): void {
    if (minutes === idle[cell]()) {
      return;
    }
    draft[cell] = minutes;
    delayed.schedule(cell);
  }

  return { idle, pick };
}
