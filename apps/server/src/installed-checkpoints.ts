import { hubModelId } from '@onart/core';

import type { HubInstall } from '@onart/contracts';
import type { HubInstallStore, InstalledCheckpoint } from '@onart/core';
import type { Logger } from 'pino';

/** The checkpoints installed from Hugging Face, as the studio holds them over their records. */
export interface InstalledCheckpoints {
  /** Every checkpoint: the same array until one is added or ended (the judgement of the models memoises on it). */
  current: () => readonly InstalledCheckpoint[];
  /** Reads the records; one that cannot be read is logged and leaves the list as it was. */
  load: () => Promise<void>;
  /** The record of the checkpoint installed from the repo `repo`, or `undefined`. */
  installed: (repo: string) => HubInstall | undefined;
  /** Whether the model `id` is an installed checkpoint. */
  has: (id: string) => boolean;
  /**
   * Keeps the record of the model `id` (atomically: a failed write leaves the old one or none and throws), then makes the model from it;
   * `changed` is told.
   */
  put: (id: string, record: HubInstall) => Promise<void>;
  /** Ends the record of the model `id` and with it the model; `changed` is told. A record that is not held is no error. */
  remove: (id: string) => Promise<void>;
}

/** What the held checkpoints are built from: the store of their records, what to tell when they change, and the log. */
export interface InstalledCheckpointsDeps {
  readonly store: HubInstallStore;
  readonly changed: () => void;
  readonly log: Pick<Logger, 'warn'>;
}

/** The records of the installed checkpoints, kept in memory over `store`. */
export function makeInstalledCheckpoints({
  store,
  changed,
  log,
}: InstalledCheckpointsDeps): InstalledCheckpoints {
  let held: readonly InstalledCheckpoint[] = [];
  return {
    current: () => held,
    load: async () => {
      try {
        held = (await store.read()).map((record) => ({ id: hubModelId(record.repo), record }));
      } catch (error) {
        log.warn({ err: error }, 'the records of the installed checkpoints were not read');
      }
    },
    installed: (repo) => held.find((one) => one.record.repo === repo)?.record,
    has: (id) => held.some((one) => one.id === id),
    put: async (id, record) => {
      await store.put(id, record);
      held = [...held.filter((one) => one.id !== id), { id, record }];
      changed();
    },
    remove: async (id) => {
      await store.remove(id);
      held = held.filter((one) => one.id !== id);
      changed();
    },
  };
}
