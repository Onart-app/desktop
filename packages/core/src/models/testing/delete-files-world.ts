import { makeManualTimers } from '../../system/testing/index.ts';
import { makeDeleteFiles } from '../application/delete-files.ts';
import { loraInventory } from '../application/deletion-inventory.ts';
import { makeFakeRecycler, makeMemoryHolding } from './index.ts';

import type { DeleteFilesDeps } from '../application/delete-files.ts';
import type { HeldFile } from '../application/deletion-ports.ts';

/** The studio's own LoRA file in the world of the delete tests. */
export const A = 'hf\\o\\r\\a.safetensors';
/** A second catalog name. */
export const B = 'hf\\o\\r\\b.safetensors';
/** The hash of {@link A}. */
export const SHA = 'a'.repeat(64);

/**
 * The world of the delete tests: one LoRA catalog (a file of the studio's, one he placed by hand, one in a read-only root) over the
 * memory holding folder, a fake Recycle Bin and manual timers.
 */
export const setup = (
  busy = false,
  queued: string[] = [],
  errors?: unknown[],
  release?: DeleteFilesDeps['release'],
) => {
  const holding = makeMemoryHolding();
  const recycler = makeFakeRecycler(holding.events);
  const timers = makeManualTimers();
  const cleaned: HeldFile[][] = [];
  const changes: HeldFile[][] = [];
  const part = loraInventory(
    [
      { name: A, root: 'E:\\Models', readOnly: false, bytes: 5, sha256: SHA, originRepo: 'o/r' },
      { name: 'mine.safetensors', root: 'E:\\Models', readOnly: false, bytes: 7 },
      {
        name: 'desktop.safetensors',
        root: 'C:\\Desktop',
        readOnly: true,
        bytes: 9,
        sha256: 'd'.repeat(64),
        originRepo: 'o/r',
      },
    ],
    queued,
  );
  const deletion = makeDeleteFiles({
    inventory: () =>
      Promise.resolve({
        ...part,
        busy: new Set(busy ? part.files.map((file) => file.key) : []),
      }),
    holding,
    recycler,
    cleanup: (files) => {
      cleaned.push([...files]);
      return Promise.resolve();
    },
    profilesNaming: (names) => (names.includes(A) ? ['Portrait'] : []),
    changed: ({ files }) => {
      changes.push([...files]);
    },
    timers,
    onError: (error) => {
      if (errors === undefined) {
        throw error;
      }
      errors.push(error);
    },
    ...(release === undefined ? {} : { release }),
  });
  return { deletion, holding, recycler, timers, cleaned, changes };
};

/** `mine.safetensors` is a file he placed by hand: his own act on it, through `deleteFile` of the lora's row. */
export const MINE = {
  model: 'mine.safetensors',
  root: 'E:\\Models',
  path: 'loras/mine.safetensors',
};
