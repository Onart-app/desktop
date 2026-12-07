import { randomBytes } from 'node:crypto';
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { AppError } from '@onart/contracts';

import { renameRetrying } from './rename-retrying.ts';

import type { RenameCalls } from './rename-retrying.ts';

/**
 * Writes `content` to `file` through a `.part` temp name and a rename (retried briefly while a scanner holds the file),
 * creating the folders, so a reader sees the old file or the whole new one. The temp name never stays behind.
 * `calls` are the OS calls of the rename; a test hands a rename that fails busy.
 * @throws {AppError} `INTERNAL` when the disk refuses the write.
 */
export async function writeAtomic(
  file: string,
  content: string | Uint8Array,
  calls?: RenameCalls,
): Promise<void> {
  const temp = `${file}.${randomBytes(4).toString('hex')}.part`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(temp, content);
    await renameRetrying(temp, file, calls);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw new AppError('INTERNAL', `Cannot write ${file}`, {
      details: { path: file },
      cause: error,
    });
  }
}

/**
 * Removes the `.part` temp files that writes through a temp name left in `dir` and below when their process died; a folder
 * not made yet holds none. Run it only where no such write of ours is under way.
 */
export async function sweepParts(dir: string): Promise<void> {
  const names = await readdir(dir, { recursive: true }).catch(() => [] as string[]);
  await Promise.all(
    names
      .filter((name) => name.endsWith('.part'))
      .map((name) => unlink(join(dir, name)).catch(() => undefined)), // our own temp file; one that stays is swept next time
  );
}
