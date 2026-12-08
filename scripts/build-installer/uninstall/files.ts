/**
 * The plain file and path helpers of the uninstall wizard's script: reading JSON, comparing Windows paths, weighing folders and
 * pruning empty ones. Only `node:` imports, so the bundled Node runs it straight from the install folder.
 */
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** A parsed JSON object. */
export type Json = Record<string, unknown>;

/** `value` when it is a JSON object, else undefined. */
export const asObject = (value: unknown): Json | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : undefined;

/** `value` when it is a non-empty string, else undefined. */
export const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

/** The byte order mark a record written by PowerShell may start with. */
const BOM = String.fromCharCode(0xfeff);

/** The JSON of `file` (a byte order mark allowed), or undefined for a file that is missing or not JSON. */
export const readJson = (file: string): unknown => {
  try {
    const text = readFileSync(file, 'utf8');
    return JSON.parse(text.startsWith(BOM) ? text.slice(1) : text) as unknown;
  } catch {
    return undefined; // a missing or broken record says nothing, so nothing is offered from it
  }
};

/** A folder as a comparable key: absolute, no trailing separator, one case. */
export const keyOf = (path: string): string =>
  resolve(path)
    .replace(/[\\/]+$/, '')
    .toLowerCase();

/** Whether the two paths name the same place. */
export const same = (a: string, b: string): boolean => keyOf(a) === keyOf(b);

/** Whether `child` lies below `parent` (never the same folder). */
export const isBelow = (parent: string, child: string): boolean => {
  const from = relative(resolve(parent), resolve(child));
  return from !== '' && !from.startsWith('..') && !isAbsolute(from);
};

/** Whether the two paths are the same, or one lies in the other. */
export const touches = (a: string, b: string): boolean =>
  same(a, b) || isBelow(a, b) || isBelow(b, a);

/** `value` when it is an absolute path, else undefined: a relative path in a record names nothing we may touch. */
export const absolute = (value: unknown): string | undefined => {
  const text = asString(value);
  return text !== undefined && isAbsolute(text) ? resolve(text) : undefined;
};

interface Tally {
  files: string[];
  bytes: number;
  /** True when the walk stopped at its time limit: what is counted is a lower bound. */
  partial: boolean;
}

/** Whether `path` is a link or a junction (never followed by anything here); false for a path that is not there. */
export const isLink = (path: string): boolean => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false; // gone meanwhile: no link
  }
};

/** Whether a folder on the way down from `top` to `path` (below `top`, above `path`) is a link or junction: the path lies behind it. */
export const crossesLink = (top: string, path: string): boolean => {
  for (let folder = dirname(resolve(path)); isBelow(top, folder); folder = dirname(folder)) {
    if (isLink(folder)) return true;
  }
  return false;
};

/** Whether `path` is one of `places`, or lies inside one. */
export const isIn = (path: string, places: readonly string[]): boolean =>
  places.some((place) => same(place, path) || isBelow(place, path));

/** Whether one of `places` lies strictly inside `folder`. */
export const holdsAny = (folder: string, places: readonly string[]): boolean =>
  places.some((place) => isBelow(folder, place));

/** The size of the file `path`; a file that went meanwhile weighs nothing. */
const sizeOf = (path: string): number => {
  try {
    return lstatSync(path).size;
  } catch {
    return 0; // gone meanwhile
  }
};

/**
 * Every file below `folder` with its size; a link is counted, never followed. A walk with `until` (a clock time in milliseconds)
 * stops at the first folder it reaches after that time and says so in `partial`: a count that never runs for ever. An entry that
 * is one of `skip` (another row's place) is neither entered nor counted.
 */
export const walk = (
  folder: string,
  into: Tally = { files: [], bytes: 0, partial: false },
  until = Infinity,
  skip: readonly string[] = [],
): Tally => {
  if (into.partial || Date.now() > until) {
    into.partial = true;
    return into;
  }
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return into; // a folder that is not there holds nothing
  }
  for (const entry of entries) {
    const path = join(folder, entry.name);
    if (skip.some((place) => same(place, path))) continue;
    if (entry.isDirectory() && !isLink(path)) {
      walk(path, into, until, skip);
      continue;
    }
    into.files.push(path);
    if (entry.isFile()) into.bytes += sizeOf(path);
  }
  return into;
};

/** What {@link weigh} found: `partial` says the time limit came first, so `bytes` and `count` are a lower bound. */
export interface Weight {
  readonly bytes: number;
  readonly count: number;
  readonly partial: boolean;
}

/**
 * Files and folders of `paths` (those that exist) weighed: a link is one entry of no weight. With `until` (a clock time in
 * milliseconds) the count ends there, partial, however large the folders are; `skip` names the places of other rows inside them.
 */
export const weigh = (
  paths: readonly string[],
  until = Infinity,
  skip: readonly string[] = [],
): Weight => {
  let bytes = 0;
  let count = 0;
  let partial = false;
  for (const path of paths) {
    if (Date.now() > until) {
      partial = true;
      break;
    }
    let facts;
    try {
      facts = lstatSync(path);
    } catch {
      continue; // gone meanwhile: nothing to weigh
    }
    if (facts.isDirectory()) {
      const tally = walk(path, undefined, until, skip);
      bytes += tally.bytes;
      count += tally.files.length;
      partial ||= tally.partial;
    } else {
      bytes += facts.isFile() ? facts.size : 0;
      count += 1;
    }
  }
  return { bytes, count, partial };
};

/** Whether `file` is a regular file of exactly `size` bytes: the cheap half of {@link holds}, which reads nothing. */
export const hasSize = (file: string, size: number): boolean => {
  try {
    const facts = lstatSync(file);
    return facts.isFile() && facts.size === size;
  } catch {
    return false; // not there: it holds nothing
  }
};

/** The sha256 of `file`, or undefined when it cannot be read. */
const sha256Of = (file: string): string | undefined => {
  try {
    return createHash('sha256').update(readFileSync(file)).digest('hex');
  } catch {
    return undefined; // an unreadable file matches no hash
  }
};

/** Whether `file` is a regular file holding exactly `size` bytes of sha256 `sha`. */
export const holds = (file: string, size: number, sha: string): boolean => {
  try {
    const facts = lstatSync(file);
    return facts.isFile() && facts.size === size && sha256Of(file) === sha;
  } catch {
    return false; // not there: it holds nothing
  }
};

/**
 * Removes the folders above the removed path `gone` that the removal left empty, bottom up, and stops at the first that holds
 * anything, at one of `keep`, or at `top` (which goes too when it is empty, unless it is a drive's top). Nothing beside the way up
 * is looked at: an empty folder of his elsewhere in `top` stays.
 */
export const pruneUp = (gone: string, top: string, keep: readonly string[] = []): void => {
  const driveTop = dirname(resolve(top)) === resolve(top);
  for (let folder = dirname(gone); isIn(folder, [top]); folder = dirname(folder)) {
    if (isIn(folder, keep) || (driveTop && same(top, folder))) return;
    try {
      rmdirSync(folder); // only an empty folder goes
    } catch {
      return; // not empty: it and the folders above it stay
    }
    if (same(top, folder)) return;
  }
};

/** Takes a link or junction away without touching what it points to: `unlink`, and `rmdir` for a folder link that refuses it. */
const dropLink = (path: string): void => {
  try {
    unlinkSync(path);
  } catch {
    rmdirSync(path); // a folder link some systems take only this way; throws again when it is not a link at all
  }
};

/**
 * Removes `path` whole: a file, a link (never followed), or a folder with all it holds, except what is in `keep` (a place of a row
 * that stays, which keeps every folder above it too). A file that will not go (a lock) is stepped past, and the folder it lies in is
 * added to `failed`; the rest goes on. Returns whether `path` is gone. `freed`, when given, gains the size of every regular file this
 * call took away (a link weighs nothing, a file that would not go is not counted).
 */
export const removeEntry = (
  path: string,
  keep: readonly string[],
  failed: Set<string>,
  freed?: { bytes: number },
): boolean => {
  if (isIn(path, keep)) return false;
  let facts;
  try {
    facts = lstatSync(path);
  } catch {
    return true; // already gone
  }
  const folder = facts.isDirectory();
  try {
    if (!folder) {
      if (facts.isSymbolicLink()) {
        dropLink(path);
      } else {
        unlinkSync(path);
        if (freed !== undefined) freed.bytes += facts.size;
      }
      return true;
    }
    const gone = readdirSync(path)
      .map((name) => removeEntry(join(path, name), keep, failed, freed))
      .every(Boolean);
    if (gone) rmdirSync(path);
    return gone;
  } catch {
    failed.add(folder ? path : dirname(path)); // a lock or a permission: named on the finish page
    return false;
  }
};

/** Whether `folder` holds an entry other than the files named `ignore` (false for a folder that is not there). */
export const holdsOther = (folder: string, ignore: readonly string[]): boolean => {
  try {
    return readdirSync(folder).some((name) => !ignore.includes(name));
  } catch {
    return false; // not there: it holds nothing
  }
};

/** The names of the folders directly in `folder` (none for one that is not there). */
export const subfolders = (folder: string): string[] => {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return []; // no folder, no subfolders
  }
};
