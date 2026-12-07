import { reject } from './hub-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { FakeError } from './hub-studio.ts';
import type { Deleted } from '@onart/contracts';

/** The test's view of one catalog's `delete` and `undoDelete`. */
export interface DeleteLog {
  /** The input of every delete call, in order. */
  deletes: unknown[];
  /** The hold of every undo, in order. */
  undone: string[];
  /** What the next deletes answer besides the hold: what stayed because another model needs it, the profiles that name it. */
  answer: Partial<Pick<Deleted, 'kept' | 'profiles'>>;
  /** The next delete is refused with this error (once). */
  refuse: (error: FakeError) => void;
}

/** What the fake studio does to its own lists when a delete or an undo comes. */
interface DeleteHooks {
  /** A delete went through: the files leave the studio's lists and its `installed` event is sent. */
  deleted: (input: never) => void;
  /** An undo went through: the files are back and the event is sent. */
  undone: () => void;
}

/**
 * Grafts `delete` and `undoDelete` onto `group` (`models`, `llm` or `loras`) of the fake studio's client. A delete is logged, answers a hold
 * (`hold_000…1`, `…2`) with the sizes of a file of 1 MB and what `answer` says, and calls `hooks.deleted` so the fake's lists follow; an undo
 * is logged and calls `hooks.undone`.
 */
export function graftDeletes(
  holder: { client: StudioClient },
  group: 'models' | 'llm' | 'loras',
  hooks: DeleteHooks,
): DeleteLog {
  let refusal: FakeError | null = null;
  const log: DeleteLog = {
    deletes: [],
    undone: [],
    answer: {},
    refuse: (error) => {
      refusal = error;
    },
  };
  const client = holder.client as unknown as Record<string, Record<string, unknown>>;
  const remove = (input: never): Promise<Deleted> => {
    log.deletes.push(structuredClone(input));
    if (refusal !== null) {
      const error = refusal;
      refusal = null;
      return reject(error);
    }
    hooks.deleted(input);
    const holdId = `hold_${log.deletes.length.toString(16).padStart(16, '0')}`;
    return Promise.resolve({
      holdId,
      removed: [{ name: 'model.gguf', bytes: 1_000_000 }],
      kept: [],
      profiles: [],
      freedBytes: 1_000_000,
      broken: [],
      ...structuredClone(log.answer),
    } as Deleted);
  };
  holder.client = {
    ...client,
    [group]: {
      ...client[group],
      delete: remove,
      ...(group === 'loras' ? {} : { deleteFile: remove }),
      undoDelete: ({ holdId }: { holdId: string }) => {
        log.undone.push(holdId);
        hooks.undone();
        return Promise.resolve({ restored: [] });
      },
    },
  } as unknown as StudioClient;
  return log;
}
