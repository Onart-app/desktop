import { ref, shallowRef } from 'vue';

import { createFlips } from './act-flips.ts';
import { createGroups } from './act-group.ts';
import { newAct } from './act-history.ts';

import type { Side } from '@onart/contracts';
import type { ActEntry, ActInput } from './act-history.ts';

/** What the journals of the two sides share: the one counter of ids and records, and the depth. */
interface JournalShared {
  /** The id the next row gets, as a number (the count of records so far plus one). */
  next: () => number;
  /** Counts one record. */
  bump: () => void;
  depth: () => number;
}

/** One side's journal: its rows, its pulse, its fence, and the flips and group doors that work on them. */
function createJournal(side: Side, shared: JournalShared) {
  const rows = shallowRef<readonly ActEntry[]>([]);
  /** Counts every change of the journal: a record and each flip that went. The icon's dot restarts its ping on it. */
  const pulse = ref(0);
  /** The group the keys' undo (Ctrl+Z, the bar's ↶) may not leave, or null. The list's rows still walk anywhere. */
  const fence = ref<string | null>(null);
  const flips = createFlips({
    rows,
    pulse,
    recorded: shared.next,
    depth: shared.depth,
    fence: () => fence.value,
  });
  /** A row of `input` with the next id; the id counts as a record for a walk or a flip under way. */
  const stamp = (input: ActInput): ActEntry => {
    const id = `act-${String(shared.next())}`;
    shared.bump();
    return newAct(input, id, Date.now(), side === 'session');
  };
  const groups = createGroups({ rows, pulse, fence, stamp, moveOn: shared.bump });
  return { rows, pulse, fence, stamp, ...flips, ...groups };
}

/** The two sides' journals, which count their records on one counter (an id is never given twice) and keep the depth `depth` says. */
export function createJournals(depth: () => number) {
  let nextId = 1;
  const shared: JournalShared = {
    next: () => nextId,
    bump: () => {
      nextId += 1;
    },
    depth,
  };
  return { normal: createJournal('normal', shared), session: createJournal('session', shared) };
}
