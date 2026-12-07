import { AppError } from '@onart/contracts';

import { HELPER_RUNNER_TABLE, isOwnFolder, runnerOfFile } from './kinds.ts';

import type { HelperEntry, HelperFetch } from './entry.ts';
import type { HelperRunner } from '@onart/contracts';

// The files of an entry: its primary file and the companions its runner reads, each with the role and the folder the runner table gives it.

/** One file of an entry, placed by its role under its runner's folder. */
export interface EntryFile {
  /** The role the runner names the file by; the primary file's is the runner's first. */
  readonly role: string;
  readonly primary: boolean;
  /** The folder under a model root the engine reads the file from. */
  readonly folder: string;
  /** The path under that folder, `/` between segments. */
  readonly file: string;
  readonly bytes?: number | undefined;
  readonly sha256?: string | undefined;
  readonly fetch?: HelperFetch | undefined;
}

/** The runner an entry runs on. */
const runnerOfEntry = (entry: HelperEntry): HelperRunner =>
  runnerOfFile(entry.kind, entry.file, entry.runner, entry.architecture);

/**
 * Whether an entry is a model of several files, or of one that lies outside its kind's folder: its files are found where the engine
 * reads them (a stat per root) and not in the scan of the kind's folder.
 */
export const isSeveralFiles = (entry: HelperEntry): boolean =>
  (entry.companions?.length ?? 0) > 0 ||
  (entry.runner !== undefined && !isOwnFolder(entry.kind, entry.runner));

/** The files of the entries of several files that lie in a folder the image-model scan reads, each by its folder, path and pinned size: what that scan leaves out. */
export const claimedFilesOf = (
  entries: readonly HelperEntry[],
): { folder: string; file: string; bytes: number }[] =>
  entries
    .filter(isSeveralFiles)
    .flatMap((entry) =>
      entryFiles(entry).flatMap(({ folder, file, bytes }) =>
        bytes === undefined ? [] : [{ folder, file, bytes }],
      ),
    );

/**
 * The files of an entry, the primary one first. A companion's folder is the one its role has in the runner table.
 * @throws {AppError} `INTERNAL` for a companion whose role the runner does not read.
 */
export function entryFiles(entry: HelperEntry): EntryFile[] {
  const roles = HELPER_RUNNER_TABLE[runnerOfEntry(entry)].roles;
  const [first] = roles;
  const files: EntryFile[] = [
    {
      role: first.role,
      primary: true,
      folder: first.folder,
      file: entry.file,
      bytes: entry.bytes,
      sha256: entry.sha256,
      fetch: entry.fetch,
    },
  ];
  for (const companion of entry.companions ?? []) {
    const role = roles.find((one) => one.role === companion.role);
    if (role === undefined) {
      throw new AppError(
        'INTERNAL',
        `${entry.file} names a ${companion.role} file its runner does not read`,
      );
    }
    files.push({
      role: role.role,
      primary: false,
      folder: role.folder,
      file: companion.file,
      bytes: companion.bytes,
      sha256: companion.sha256,
      fetch: companion.fetch,
    });
  }
  return files;
}
