import { createHash } from 'node:crypto';

import { mibOf } from './table-types.ts';

import type { MemoryPart, MemoryPartKey } from '@onart/contracts';
import type { Reading } from './probe.ts';
import type { Tracked } from './table-types.ts';

// What the engine holds outside our holds (`untracked` in its reading), as rows the window can name: a model a job's graph
// loaded by itself, or one left over from before. A re-read of a file one of our parts holds is that part's, not a row.

/** The key of an untracked row: `untracked:` and 16 hex digits of the file and class, in the shape every part key has. */
const untrackedKeyOf = (file: string, loaderClass: string): MemoryPartKey =>
  `untracked:${createHash('sha1').update(`${loaderClass}\n${file}`).digest('hex').slice(0, 16)}`;

/** The file's own name, whichever slash the engine wrote. */
const baseNameOf = (file: string): string => file.split(/[\\/]/).at(-1) ?? file;

/**
 * The rows for what the engine holds outside our holds: each untracked patcher whose file none of our parts holds.
 * They are not ours to move: `untracked`, not chosen, with no action.
 */
export const untrackedPartsOf = (
  engine: NonNullable<Reading['engine']> | undefined | null,
  tracked: readonly Tracked[],
): MemoryPart[] => {
  if (engine === undefined || engine === null) {
    return [];
  }
  const ours = new Set(tracked.flatMap((part) => (part.file === undefined ? [] : [part.file])));
  return engine.untracked
    .filter((held) => !ours.has(held.file))
    .map((held) => {
      const sizeMb = mibOf(held.sizeBytes);
      const vramMb = mibOf(held.vramBytes);
      const name = held.file === '' ? held.class : baseNameOf(held.file);
      return {
        key: untrackedKeyOf(held.file, held.class),
        role: 'diffusion',
        loadType: 'diffusion',
        name: name === '' ? 'model' : name,
        ...(name === '' ? { unnamed: true as const } : {}),
        ...(held.file === '' ? {} : { file: held.file }),
        models: [],
        chosen: false,
        untracked: true,
        device: 'gpu',
        cpuAllowed: false,
        state: 'loaded',
        place: vramMb > 0 ? 'vram' : 'ram',
        sizeMb,
        sizeFrom: 'memory',
        vramMb,
        ramMb: Math.max(0, sizeMb - vramMb),
        ramApprox: false,
        loading: null,
        use: null,
        neededBy: 0,
        auto: false,
        where: 'vram',
        placement: null,
        parked: false,
        stale: false,
      } satisfies MemoryPart;
    });
};
