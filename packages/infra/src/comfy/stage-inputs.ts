import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { AppError } from '@onart/contracts';

import { renameRetrying } from '../files/rename-retrying.ts';
import { isJobOutput, JOB_OUTPUT_FOLDER } from './forget-files.ts';

import type { EngineInput } from '@onart/contracts';
import type { Dirent } from 'node:fs';

/** The sha256 of a file, hex; undefined when it cannot be read. */
const fileSha256 = async (path: string): Promise<string | undefined> => {
  try {
    const hash = createHash('sha256');
    await pipeline(createReadStream(path), hash);
    return hash.digest('hex');
  } catch {
    return undefined;
  }
};

/**
 * Copies a job's input files into the engine's input folder under their content names
 * (local disk, no upload). A file already there with the same sha256 is
 * kept; the source must hash to `input.sha256` (else `INVALID_INPUT`). Copies land under a
 * temp name first, then a rename, so the engine never reads half a file.
 */
export const stageInputs = async (
  inputs: readonly EngineInput[],
  inputDir: string,
): Promise<void> => {
  await mkdir(inputDir, { recursive: true });
  for (const input of inputs) {
    if (basename(input.name) !== input.name || input.name.startsWith('.')) {
      throw new AppError(
        'INVALID_INPUT',
        `engine input name "${input.name}" is not a plain file name`,
      );
    }
    const target = join(inputDir, input.name);
    if ((await fileSha256(target)) === input.sha256) {
      continue;
    }
    const sourceHash = await fileSha256(input.source);
    if (sourceHash !== input.sha256) {
      throw new AppError(
        'INVALID_INPUT',
        sourceHash === undefined
          ? `the input ${input.source} cannot be read`
          : `the input ${input.source} changed: its sha256 is not ${input.sha256}`,
        { details: { source: input.source } },
      );
    }
    const temp = `${target}.${randomBytes(4).toString('hex')}.part`;
    try {
      await copyFile(input.source, temp);
      await renameRetrying(temp, target);
    } catch (error) {
      await unlink(temp).catch(() => undefined); // the copy may never have started: nothing of the job's is lost
      throw error;
    }
  }
};

/** A name only `stageInputs` writes: a content name (`<sha256>.<extension>`) or its temp (`<name>.<hex>.part`). */
const STAGED_NAME = /^[0-9a-f]{64}\.[a-z0-9]+(\.[0-9a-f]+\.part)?$/;

/** Whether the file was last written before `moment` (epoch ms); one that cannot be read counts as new, so it stays. */
const writtenBefore = (path: string, moment: number): Promise<boolean> =>
  stat(path).then(
    ({ mtimeMs }) => mtimeMs < moment,
    () => false,
  );

/**
 * Removes the plain files of `dir` that `ours` names; given `bornBefore` (epoch ms), only those last written before it, so a
 * sweep that runs beside work never takes a file that work wrote since. No folder, or one that cannot be read, removes
 * nothing: an engine start must not fail over housekeeping, and the next start sweeps again. A file that cannot be removed
 * (a scanner holds it) stays for the next start; any other file, a folder or a link is not ours and is never touched.
 * Returns how many files went.
 */
const sweepFiles = async (
  dir: string,
  ours: (name: string) => boolean,
  bornBefore?: number,
): Promise<number> => {
  const entries = await readdir(dir, { withFileTypes: true }).catch((): Dirent[] => []);
  let removed = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !ours(entry.name)) {
      continue;
    }
    const path = join(dir, entry.name);
    if (bornBefore !== undefined && !(await writtenBefore(path, bornBefore))) {
      continue;
    }
    await unlink(path).then(
      () => (removed += 1),
      () => undefined, // busy or already gone: the next start sweeps it again
    );
  }
  return removed;
};

/**
 * Removes what earlier jobs staged in `<engineDir>\input`, the plain files with a name only `stageInputs` writes (the
 * anonymous session's inputs are removed by `forgetJobFiles`). Run before an engine start: a job stages its inputs after
 * `ensureRunning`, so none a job still needs is there then. Returns how many files went (see `sweepFiles`).
 */
export const sweepEngineInputs = (engineDir: string): Promise<number> =>
  sweepFiles(join(engineDir, 'input'), (name) => STAGED_NAME.test(name));

/**
 * {@link sweepFiles} over the output folder the sweeps clear (`JOB_OUTPUT_FOLDER`), by the name test `ours`; the folder itself
 * stays. Returns how many files went.
 */
export const sweepOutputFolders = (
  engineDir: string,
  ours: (name: string) => boolean,
  bornBefore?: number,
): Promise<number> => sweepFiles(join(engineDir, 'output', JOB_OUTPUT_FOLDER), ours, bornBefore);

/**
 * Removes what earlier jobs' save nodes left in `<engineDir>\output\onart` (a frame whose save failed leaves its file, and
 * nothing else owns it), the plain files named `<jobId>_<NNNNN>_.png`. Run before an
 * engine start, with the inputs' sweep: a job saves its frame before the lane moves on, so no file a job still needs is there
 * then. Returns how many files went.
 */
export const sweepEngineOutputs = (engineDir: string): Promise<number> =>
  sweepOutputFolders(engineDir, isJobOutput);
