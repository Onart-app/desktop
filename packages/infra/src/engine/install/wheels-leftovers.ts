import { existsSync } from 'node:fs';
import { rm, stat, utimes } from 'node:fs/promises';

import { refuseHeldInstallLock } from './install-lock.ts';
import { engineLayout } from './layout.ts';

import type { BuildLeft } from '@onart/core';

/** How long the wheels a stopped install keeps stay when no install has used them: a week, then the studio removes them. */
export const WHEELS_KEPT_MS = 7 * 86_400_000;

/** The folder the install of the engine home `home` keeps its wheels in. */
export const wheelsFolderOf = (home: string): string => engineLayout(home).wheelsDir;

/**
 * Marks the wheels folder as used now, so the time it is kept counts from the last install that read it (a retry that finds every
 * wheel in place writes none). A folder that cannot be marked only ages sooner: nothing is lost.
 */
export const touchWheels = async (folder: string): Promise<void> => {
  const now = new Date();
  await utimes(folder, now, now).catch(() => undefined);
};

/** Removes the wheels folder whole; it holds nothing of his, so nothing stays (the removal act's shape for a build). */
export const removeWheels = async (folder: string): Promise<BuildLeft> => {
  await rm(folder, { recursive: true, force: true });
  return { files: 0, bytes: 0 };
};

/** Whether a live install holds `lock`; a lock whose process is gone (a crash, a power cut) holds nothing. */
const lockHeld = async (lock: string): Promise<boolean> => {
  if (!existsSync(lock)) return false;
  try {
    await refuseHeldInstallLock(lock);
    return false;
  } catch {
    return true; // held, or it could not be read: the wheels stay for the next check
  }
};

/**
 * Removes the wheels of the engine home `home` when no install has used them for {@link WHEELS_KEPT_MS} before `now` (epoch ms).
 * Never while a live install holds the home (`install.lock`); a lock left by an install whose process is gone does not keep them.
 * True when they went. The caller asks it only while the studio's own engine work is idle.
 */
export const sweepWheels = async (home: string, now: number): Promise<boolean> => {
  const layout = engineLayout(home);
  if (await lockHeld(layout.installLock)) {
    return false;
  }
  const facts = await stat(layout.wheelsDir).catch(() => undefined); // no folder: nothing to remove
  if (facts?.isDirectory() !== true || now - facts.mtimeMs < WHEELS_KEPT_MS) {
    return false;
  }
  await removeWheels(layout.wheelsDir);
  return true;
};
