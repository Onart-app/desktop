import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import { sha256OfFile } from '../../files/sha256-of-file.ts';

import type { ActFile } from '@onart/core';
import type { InstallContext } from './context.ts';
import type { PackageFile, PythonArchive } from './wheel-list.ts';
import type { InstallStepId } from './types.ts';

/** The Python archive as the file source takes it: the row «Python 3.12», owned by the Python alone. */
export const pythonFileOf = (archive: PythonArchive): ActFile => ({
  kind: 'engine',
  label: { what: 'python', version: archive.version.split('.').slice(0, 2).join('.') },
  url: archive.url,
  sha256: archive.sha256,
  bytes: archive.size,
  name: archive.file,
  owner: `python-${archive.version}`,
});

/** A package file of the build's list as the file source takes it: every one of a build is one owner, «Пакети рушія». */
export const packageFileOf = (ctx: InstallContext, file: PackageFile): ActFile => ({
  kind: 'engine',
  label: { what: 'packages', build: ctx.build },
  url: file.url,
  sha256: file.sha256,
  bytes: file.size,
  name: file.file,
  owner: `packages-${ctx.build}`,
});

/** True when `folder` holds the file whole: the pinned size and sha256. */
const lies = async (folder: string, file: ActFile): Promise<boolean> => {
  const path = join(folder, file.name);
  const facts = await stat(path).catch(() => undefined);
  return facts?.size === file.bytes && (await sha256OfFile(path)) === file.sha256;
};

/**
 * Has the install's files lie in `folder`, checked, through the act's file source (the studio's one download chain: each file is a
 * row of «Завантаження» that waits its turn, resumes after a stop and can be stopped). A file already there with its pinned size and
 * sha256 is not asked for again. The step's byte meter follows the files that are fetched.
 * @returns how many files were fetched
 * @throws AppError `CANCELLED` when the install was stopped or a row of it was; the downloader's failure otherwise
 */
export const fetchFiles = async (
  ctx: InstallContext,
  step: InstallStepId,
  files: readonly ActFile[],
  folder: string,
): Promise<number> => {
  const source = ctx.options.files;
  if (source === undefined) {
    throw new AppError('INTERNAL', 'the engine install was given no file source');
  }
  const missing: ActFile[] = [];
  for (const file of files) {
    ctx.checkAbort();
    if (!(await lies(folder, file))) missing.push(file);
  }
  if (missing.length === 0) {
    ctx.note(step, 'files in place, none to fetch');
    return 0;
  }
  ctx.note(step, `fetching ${String(missing.length)} of ${String(files.length)} file(s)`);
  for (const file of missing) ctx.bytes.announce(step, file.name, file.bytes);
  await source.fetch({
    files: missing,
    folder,
    signal: ctx.options.signal,
    onProgress: (index, progress) => {
      const name = missing[index]?.name;
      if (name === undefined) return;
      if (progress.received >= progress.total) ctx.bytes.finish(step, name);
      else ctx.bytes.progress(step, name, progress.received);
    },
  });
  ctx.bytes.settle(step);
  return missing.length;
};
