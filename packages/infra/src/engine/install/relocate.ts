import { readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { AppError } from '@onart/contracts';

import { ownedFolder } from '../../files/owned-folder.ts';
import { rebased } from '../engine-install.ts';

import { driveOf } from './helpers.ts';
import { engineLayout } from './layout.ts';
import { readInstallRecord, writeInstallRecord } from './record.ts';

/** The `home` line of `pyvenv.cfg`: the managed Python the venv's launcher starts. */
const VENV_HOME = /^(home\s*=\s*)(.+?)(\s*)$/im;

/** Points the venv's launcher at the managed Python where it now stands, when that Python lay in the build. */
const rebaseVenv = async (from: string, to: string): Promise<void> => {
  const file = join(engineLayout(to).venvDir, 'pyvenv.cfg');
  const text = await readFile(file, 'utf8').catch(() => undefined);
  if (text === undefined) {
    return; // no venv file: the install record's own check finds the build incomplete
  }
  await writeFile(
    file,
    text.replace(
      VENV_HOME,
      (_line, key: string, path: string, end: string) => `${key}${rebased(path, from, to)}${end}`,
    ),
  );
};

/** Names the build's new place in its install record: every path the record keeps that lay in the build. */
const rebaseRecord = async (from: string, to: string): Promise<void> => {
  const file = engineLayout(to).installRecord;
  const record = await readInstallRecord(file);
  const paths = record?.paths;
  if (record === undefined || typeof paths !== 'object' || paths === null) {
    throw new AppError('ENGINE_UNAVAILABLE', `${file} names no paths: the build is not complete`);
  }
  const moved = Object.fromEntries(
    Object.entries(paths).map(([key, value]) => [
      key,
      typeof value === 'string' ? rebased(value, from, to) : value,
    ]),
  );
  await writeInstallRecord(file, { ...record, paths: moved });
};

/**
 * Moves a complete ComfyUI build from `from` to `to` on the same drive (one rename, no copy) and names its new place where the
 * build keeps its own: the venv's managed Python and the install record's paths. The model paths file is written again before every
 * engine start. A rename that is refused, or a rewrite that fails, leaves the build where it was.
 * @throws {AppError} `INVALID_INPUT` when the two places are on different drives (a move there is a copy of gigabytes).
 */
export const relocateBuild = async (from: string, to: string): Promise<void> => {
  const [source, target] = [resolve(from), resolve(to)];
  if (driveOf(source)?.toUpperCase() !== driveOf(target)?.toUpperCase()) {
    throw new AppError(
      'INVALID_INPUT',
      `${source} and ${target} are on different drives: the build is not moved`,
    );
  }
  await ownedFolder(dirname(target)); // the engines' root the build goes into: marked when made now
  await rename(source, target);
  try {
    await rebaseVenv(source, target);
    await rebaseRecord(source, target);
  } catch (error) {
    await rename(target, source);
    throw error;
  }
};
