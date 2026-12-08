/**
 * The files an engine install fetches besides its pinned sources: the Python archive and, for each torch build, every wheel (or
 * source archive) its lock names, each with the URL and sha256 it is fetched by. The lists are written at development time by
 * `scripts/engine-install-files.ts` from the public indexes and shipped beside the locks; an install never asks an index.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Sha256Schema } from '@onart/contracts';
import { z } from 'zod';

/** A file name as the folder holds it: one plain name, never a path. */
const FileNameSchema = z.string().regex(/^[\w.+-]+$/);

/** One file of a package lock: a wheel, or the source archive of a package that has no wheel. */
const PackageFileSchema = z.object({
  /** The package's name as the lock writes it. */
  name: z.string().min(1),
  /** The version the lock pins, local part included (`2.10.0+cu130`). */
  version: z.string().min(1),
  /** The file's name in the folder `uv` is pointed at (the wheel's own name, a `+` literal). */
  file: FileNameSchema,
  url: z.url().refine((url) => url.startsWith('https://'), 'an https URL'),
  sha256: Sha256Schema,
  size: z.int().positive(),
});

/** One file of a build's list. */
export type PackageFile = z.infer<typeof PackageFileSchema>;

/**
 * What one torch build fetches for its packages. `files` holds one file per package of the lock, and the build constraints' own
 * pins (the build backend of a source-only package), all of them for Windows on Python 3.12.
 */
export const WheelListSchema = z.object({
  /** The lock the list was written from, by name. */
  lock: z.string().min(1),
  files: z.array(PackageFileSchema).min(1),
});

/** A build's checked file list. */
export type WheelList = z.infer<typeof WheelListSchema>;

/** The managed Python's archive: where uv would fetch it and what it must hash to. */
export const PythonArchiveSchema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  /** The version of the uv that names this release: the one the app ships, which looks the archive up in the mirror by it. */
  uv: z.string().regex(/^\d+\.\d+\.\d+$/),
  /** The release the archive belongs to: the folder of a mirror (`20260610`). */
  release: z.string().regex(/^\d{8}$/),
  /** The archive's name, a `+` literal (`cpython-3.12.13+20260610-…tar.gz`). */
  file: FileNameSchema,
  url: z.url().refine((url) => url.startsWith('https://'), 'an https URL'),
  sha256: Sha256Schema,
  size: z.int().positive(),
});

/** The pinned Python archive. */
export type PythonArchive = z.infer<typeof PythonArchiveSchema>;

/** The Python archive's file, relative to the resources folder. */
export const PYTHON_ARCHIVE_FILE = 'python-archive.json';

/** A package pin of a lock: `name==version` at the start of a line. */
const PIN = /^([A-Za-z0-9][A-Za-z0-9._-]*)==(\S+)/;

const HASH = /^\s+--hash=sha256:([0-9a-f]{64})/;

/** One pin of a lock with the hashes of every file it allows. */
export interface LockPin {
  readonly name: string;
  readonly version: string;
  readonly hashes: ReadonlySet<string>;
}

/** A package name in the form every index compares by (PEP 503). */
export const normalizedName = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

/** The pins of a lock (or of a build-constraints file, which has the same shape): name, version and the hashes under it. */
export const parseLock = (text: string): LockPin[] => {
  const pins: { name: string; version: string; hashes: Set<string> }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [, name, version] = PIN.exec(line) ?? [];
    if (name !== undefined && version !== undefined) {
      pins.push({ name, version, hashes: new Set() });
      continue;
    }
    const hash = HASH.exec(line)?.[1];
    if (hash !== undefined) pins.at(-1)?.hashes.add(hash);
  }
  return pins;
};

/** The list's file for `lock`, next to it: `requirements.cu126.lock` -> `requirements.cu126.files.json`. */
export const wheelListFile = (lock: string): string => lock.replace(/\.lock$/, '.files.json');

/**
 * Why `list` does not serve `pins` (the lock's, then the build constraints'), or undefined when it does: every pin has a file of
 * its version whose sha256 the pin allows, and no file name is taken twice.
 */
export const listProblem = (pins: readonly LockPin[], list: WheelList): string | undefined => {
  const names = new Set<string>();
  for (const file of list.files) {
    if (names.has(file.file)) return `${file.file} is listed twice`;
    names.add(file.file);
  }
  for (const pin of pins) {
    const wanted = normalizedName(pin.name);
    const served = list.files.some(
      (file) =>
        normalizedName(file.name) === wanted &&
        file.version === pin.version &&
        pin.hashes.has(file.sha256),
    );
    if (!served) return `${pin.name} ${pin.version} has no file in the list that its lock allows`;
  }
  return undefined;
};

/**
 * Why the lock `lock` and its file list, both in `folder`, cannot serve an install, or undefined when they can: a file missing, or a
 * pin (of the lock or of the build constraints `constraints`) the list has no allowed file for.
 */
export const lockFilesProblem = async (
  folder: string,
  lock: string,
  constraints: string,
): Promise<string | undefined> => {
  const read = (name: string): Promise<string | undefined> =>
    readFile(join(folder, name), 'utf8').catch(() => undefined);
  const [lockText, listText, constraintsText] = await Promise.all(
    [lock, wheelListFile(lock), constraints].map(read),
  );
  if (lockText === undefined || listText === undefined || constraintsText === undefined) {
    return `${lock}, its file list and ${constraints} are not all among the engine files`;
  }
  let json: unknown;
  try {
    json = JSON.parse(listText);
  } catch {
    return `${wheelListFile(lock)} is not JSON`; // the text of the parse error names nothing a person could use
  }
  const list = WheelListSchema.safeParse(json);
  if (!list.success) return `${wheelListFile(lock)} is not a file list`;
  return listProblem([...parseLock(lockText), ...parseLock(constraintsText)], list.data);
};

/** Reads a build's list from `file`. */
export const readWheelList = async (file: string): Promise<WheelList> =>
  WheelListSchema.parse(JSON.parse(await readFile(file, 'utf8')));

/** Reads the pinned Python archive from `file`. */
export const readPythonArchive = async (file: string): Promise<PythonArchive> =>
  PythonArchiveSchema.parse(JSON.parse(await readFile(file, 'utf8')));
