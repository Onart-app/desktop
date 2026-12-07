import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { engineLayout } from './layout.ts';

/**
 * What an aside build of ComfyUI carries from its first write until its install record lands, so a build stopped half-way (a crash,
 * a power cut) is told from a folder he made by hand: only a folder with this mark and no `install.json` is a work folder of ours.
 */
export const WORK_MARKER = '.onart-work.json';

/** Writes the mark into `home` (made if it is not there yet): the first thing an aside install writes. */
const markWorkFolder = async (home: string): Promise<void> => {
  await mkdir(home, { recursive: true });
  await writeFile(
    join(home, WORK_MARKER),
    `${JSON.stringify({ engine: 'comfy', startedAt: new Date().toISOString() })}\n`,
  );
};

/**
 * Marks `home` as work when an install builds it aside and changes something (`aside`, not `dryRun`); answers what takes the mark
 * off again once the install record has landed (nothing when it was not marked).
 */
export const markAsideBuild = async (
  home: string,
  aside: boolean | undefined,
  dryRun: boolean,
): Promise<() => Promise<void>> => {
  if (aside !== true || dryRun) {
    return () => Promise.resolve();
  }
  await markWorkFolder(home);
  return async () => {
    await rm(join(home, WORK_MARKER), { force: true });
  };
};

/**
 * Whether `home` is a ComfyUI build the studio began and did not finish: it carries our mark (a readable one) and no install record.
 * A folder without the mark is never one, whatever it holds.
 */
export const isWorkFolder = async (home: string): Promise<boolean> => {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(home, WORK_MARKER), 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || !('engine' in parsed)) {
      return false;
    }
    const record = await stat(engineLayout(home).installRecord).then(
      () => true,
      () => false,
    );
    return parsed.engine === 'comfy' && !record;
  } catch {
    return false; // no mark, or one we cannot read: not ours
  }
};
