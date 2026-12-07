import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { z } from 'zod';

import type { StartLock } from './ports.ts';
import type { Clock } from '@onart/core';

/**
 * How old a lock may get before it counts as stale even though its PID answers (a reused PID).
 * The longest start is 60 s of waiting for `/health` plus the PowerShell calls around it.
 */
export const START_LOCK_STALE_MS = 150_000;

const LockSchema = z.object({ pid: z.int().positive(), acquiredAt: z.iso.datetime() });
type LockContent = z.infer<typeof LockSchema>;

/** The lock file of the data folder `dataDir`. */
export const startLockFile = (dataDir: string): string => join(dataDir, 'run', 'start.lock');

/** What the lock needs from the machine. */
export interface StartLockDeps {
  readonly dataDir: string;
  /** This launcher's PID, written into the file. */
  readonly pid: number;
  /** True while a process with this PID exists. */
  readonly isAlive: (pid: number) => boolean;
  readonly clock: Clock;
}

/** The lock file as `tryAcquire` found it. */
type Found = { readonly kind: 'none' } | { readonly kind: 'held' } | { readonly kind: 'stale' };

/**
 * The start lock as a file created with the exclusive flag (`wx`): the OS lets exactly one
 * launcher create it. The file records `{ pid, acquiredAt }`; a holder that is dead, or older than
 * {@link START_LOCK_STALE_MS}, is stale and removed. A file that cannot be read (its writer is
 * between create and write) counts as held until it is that old by its mtime. Releasing removes
 * the file only if it still holds this launcher's own record, never a successor's.
 *
 * Known limit: two launchers that both judge the same stale file may both remove it and the
 * second remove may delete the first's fresh lock. That needs a dead holder and two launchers in
 * the same few milliseconds; the PID file and the `/health` re-check after the lock still stop a
 * second server from binding the port (a busy port is a `CONFLICT`, never a second server).
 */
export const startLockStore = (deps: StartLockDeps): StartLock => {
  const file = startLockFile(deps.dataDir);
  const now = (): number => deps.clock.now().getTime();

  /** The lock file's content; undefined when it is not readable yet (its writer is mid-write). */
  const parse = (text: string): LockContent | undefined => {
    try {
      const parsed = LockSchema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  };

  /** Whether the lock stands: held by a live launcher, recent. */
  const standing = async (text: string): Promise<'held' | 'stale'> => {
    const content = parse(text);
    if (content === undefined) {
      const modified = await stat(file).then(
        (info) => info.mtimeMs,
        () => undefined,
      );
      return modified !== undefined && now() - modified <= START_LOCK_STALE_MS ? 'held' : 'stale';
    }
    const age = now() - Date.parse(content.acquiredAt);
    return deps.isAlive(content.pid) && age <= START_LOCK_STALE_MS ? 'held' : 'stale';
  };

  const inspect = async (): Promise<Found> => {
    const text = await readFile(file, 'utf8').catch(() => undefined);
    return text === undefined ? { kind: 'none' } : { kind: await standing(text) };
  };

  const create = async (): Promise<(() => Promise<void>) | undefined> => {
    const content: LockContent = { pid: deps.pid, acquiredAt: deps.clock.now().toISOString() };
    const text = `${JSON.stringify(content)}\n`;
    try {
      await writeFile(file, text, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return undefined;
      throw error;
    }
    return async () => {
      const current = await readFile(file, 'utf8').catch(() => undefined);
      if (current === text) await rm(file, { force: true });
    };
  };

  return {
    file,
    tryAcquire: async () => {
      await mkdir(dirname(file), { recursive: true });
      const first = await create();
      if (first !== undefined) return first;
      if ((await inspect()).kind !== 'stale') return undefined;
      await rm(file, { force: true });
      return create();
    },
  };
};
