import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';

import { AppError } from '@onart/contracts';
import { z } from 'zod';

const HolderSchema = z.object({
  pid: z.int().positive(),
  startedAt: z.string(),
  token: z.string(),
});

/** Who holds `<home>\install.lock`. */
type InstallLockHolder = z.infer<typeof HolderSchema>;

/** A held install lock; `release` deletes the file only if it is still ours. */
export interface InstallLock {
  readonly release: () => Promise<void>;
}

/** What the lock needs from the machine. */
export interface InstallLockDeps {
  readonly pid?: number;
  readonly now?: () => Date;
  /** Whether a process id is alive (default: signal 0, which sends nothing). */
  readonly processAlive?: (pid: number) => boolean;
  /**
   * When the live process with this id started (ISO time), or undefined when it is gone.
   * A process that started after the lock was written is a reused PID, so the lock is stale.
   */
  readonly processStartedAt?: (pid: number) => Promise<string | undefined>;
}

/** An unreadable lock older than this is a crash between create and write, not a live install. */
const UNREADABLE_GRACE_MS = 5000;
/** Clock slack between the lock's `startedAt` and the process creation time. */
const START_SLACK_MS = 5000;

/** True when a process with this id exists; signal 0 only asks, it never signals. */
const signalZero = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

const readHolder = async (file: string): Promise<InstallLockHolder | 'unreadable' | undefined> => {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const parsed = HolderSchema.safeParse(safeJson(text));
  return parsed.success ? parsed.data : 'unreadable';
};

const safeJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const conflict = (file: string, holder: InstallLockHolder | 'unreadable'): AppError => {
  const who =
    holder === 'unreadable'
      ? 'an unreadable lock'
      : `process ${String(holder.pid)}, since ${holder.startedAt}`;
  return new AppError(
    'CONFLICT',
    `another engine install is running (${who}); ${file} stops a second one`,
    { details: { lockFile: file, ...(holder === 'unreadable' ? {} : { holder }) } },
  );
};

/**
 * Throws `CONFLICT` when a live install holds the lock. A lock is stale and ignored when its
 * process is gone, when that PID now belongs to a process that started after the lock was
 * written, or when the file is unreadable and older than a few seconds. Read-only: `--dry-run` uses it without taking the lock.
 */
export const refuseHeldInstallLock = async (
  file: string,
  deps: InstallLockDeps = {},
): Promise<void> => {
  const holder = await readHolder(file);
  if (holder === undefined) return;
  if (holder === 'unreadable') {
    const age = (deps.now?.() ?? new Date()).getTime() - (await stat(file)).mtimeMs;
    if (age < UNREADABLE_GRACE_MS) throw conflict(file, holder);
    return;
  }
  if (await holderIsGone(holder, deps)) return;
  throw conflict(file, holder);
};

/** True when the holder's process is gone or its PID now belongs to a younger process. */
const holderIsGone = async (holder: InstallLockHolder, deps: InstallLockDeps): Promise<boolean> => {
  if (!(deps.processAlive ?? signalZero)(holder.pid)) return true;
  if (deps.processStartedAt === undefined) return false;
  try {
    const started = await deps.processStartedAt(holder.pid);
    return (
      started === undefined || Date.parse(started) > Date.parse(holder.startedAt) + START_SLACK_MS
    );
  } catch {
    return false; // The query failed: keep the lock held rather than start a second install.
  }
};

/**
 * Takes `<home>\install.lock` (created exclusively, so two installs cannot both win). A held
 * lock is a `CONFLICT`; a stale one (see `refuseHeldInstallLock`) is replaced. The file
 * names the process and start time and is removed on `release`, which leaves a lock that
 * another install has taken over alone.
 */
export const acquireInstallLock = async (
  home: string,
  file: string,
  deps: InstallLockDeps = {},
): Promise<InstallLock> => {
  await mkdir(home, { recursive: true });
  const holder: InstallLockHolder = {
    pid: deps.pid ?? process.pid,
    startedAt: (deps.now?.() ?? new Date()).toISOString(),
    token: randomUUID(),
  };
  const create = (): Promise<void> =>
    writeFile(file, `${JSON.stringify(holder)}\n`, { flag: 'wx' });
  try {
    await create();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    await refuseHeldInstallLock(file, deps);
    await rm(file, { force: true });
    try {
      await create();
    } catch (second) {
      if ((second as NodeJS.ErrnoException).code !== 'EEXIST') throw second;
      throw conflict(file, (await readHolder(file)) ?? 'unreadable');
    }
  }
  return {
    release: async () => {
      const now = await readHolder(file);
      if (now !== undefined && now !== 'unreadable' && now.token === holder.token) {
        await rm(file, { force: true });
      }
    },
  };
};
