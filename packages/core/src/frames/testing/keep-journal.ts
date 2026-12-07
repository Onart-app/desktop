import { makeKeepJournal } from '../application/keep-journal.ts';

import type { KeepJournal } from '../application/keep-journal.ts';

/** A `KeepJournal` over a key-value store in memory, as `studio_meta` is; `facts` is what it keeps. */
export const makeMemoryKeepJournal = (): KeepJournal & { readonly facts: Map<string, string> } => {
  const facts = new Map<string, string>();
  const journal = makeKeepJournal({
    read: (key) => facts.get(key),
    write: (key, value) => void facts.set(key, value),
    remove: (key) => void facts.delete(key),
  });
  return { ...journal, facts };
};
