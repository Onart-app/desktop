import { learnMatches } from '@onart/core';

import type { TemplateEntry } from '@onart/contracts';
import type { EntryStore, InstalledHeader, StoredCatalog } from '@onart/core';
import type { Logger } from 'pino';

/** What the learner reads of the catalog and writes back to it. */
export interface MatchLearnerDeps {
  /** The store the blocks are kept in; absent: nothing is read. */
  readonly store: EntryStore | undefined;
  /**
   * The entries the catalog serves and the catalog as it stands (its blocks are `applied.matches`); `undefined` until the store was
   * read, so a pass never commits the bare seed over the stored catalog (its held versions, withdrawn ids and unbuilt rows).
   */
  readonly state: () =>
    | {
        readonly served: ReadonlyMap<string, TemplateEntry>;
        readonly applied: StoredCatalog;
      }
    | undefined;
  /** Which versions the store's bound never drops. */
  readonly keep: (catalog: StoredCatalog) => (entry: TemplateEntry) => boolean;
  /** Takes the catalog with the new blocks in. */
  readonly apply: (catalog: StoredCatalog) => void;
  /** Told after blocks were learnt and stored. */
  readonly changed: () => void;
  readonly log: Pick<Logger, 'warn'>;
}

/** Reads the LoRA match of the models from their own files; see {@link makeMatchLearner}. */
export interface MatchLearner {
  /** Says how an installed file's header is read; until then nothing is learnt. */
  readonly bind: (read: InstalledHeader) => void;
  /**
   * Learns the blocks of every variant whose file is whole and has none yet, and stores them. A call during a pass makes one more pass
   * after it, so a file that arrived meanwhile is seen; never rejects.
   */
  readonly learn: () => Promise<void>;
  /** Runs `job` after every job before it: a refresh and a learn both commit to the store, and a commit sweeps the staging files of another. */
  readonly exclusive: (job: () => Promise<void>) => Promise<void>;
}

/** The learner of the catalog of templates' LoRA blocks: its one-at-a-time queue, its passes and what a pass stores. */
export function makeMatchLearner(deps: MatchLearnerDeps): MatchLearner {
  let read: InstalledHeader | undefined;
  let learning: Promise<void> | undefined;
  let asked = 0; // the calls so far: one that came while a pass ran makes another pass
  let tail: Promise<void> = Promise.resolve();
  const tried = new Set<string>(); // variants whose file here gave no header: not opened again until the process restarts
  const exclusive = (job: () => Promise<void>): Promise<void> => {
    const run = tail.then(job);
    tail = run.catch(() => undefined); // the caller of `run` hears the failure; the queue goes on
    return run;
  };
  const pass = async (): Promise<void> => {
    const { store } = deps;
    const state = deps.state();
    if (store === undefined || read === undefined || state === undefined) {
      return;
    }
    const { served, applied } = state;
    const learnt = await learnMatches({
      entries: [...served.values()],
      known: applied.matches ?? {},
      read,
      tried,
    });
    if (learnt !== undefined) {
      const next = { ...applied, matches: learnt };
      await store.commit(next, deps.keep(next));
      deps.apply(next);
      deps.changed();
    }
  };
  return {
    bind: (header) => {
      read = header;
    },
    exclusive,
    learn: () => {
      if (learning !== undefined) {
        asked += 1;
        return learning;
      }
      learning = (async () => {
        let seen: number;
        do {
          seen = asked;
          await exclusive(pass).catch((error: unknown) => {
            deps.log.warn({ err: error }, 'the LoRA match of the models was not read');
          });
        } while (asked !== seen);
      })().finally(() => {
        learning = undefined;
      });
      return learning;
    },
  };
}
