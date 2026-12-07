/**
 * The plain file and path helpers of the uninstall wizard's script: reading JSON, comparing Windows paths, weighing folders and
 * pruning empty ones. Only `node:` imports, so the bundled Node runs it straight from the install folder.
 */
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, rmdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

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
}

/** Every file below `folder` with its size; a link is counted, never followed. */
export const walk = (folder: string, into: Tally = { files: [], bytes: 0 }): Tally => {
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return into; // a folder that is not there holds nothing
  }
  for (const entry of entries) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      walk(path, into);
      continue;
    }
    into.files.push(path);
    if (entry.isFile()) {
      try {
        into.bytes += lstatSync(path).size;
      } catch {
        // a file that went meanwhile weighs nothing
      }
    }
  }
  return into;
};

/** Files and folders of `paths` (those that exist) weighed: a link is one entry of no weight. */
export const weigh = (paths: readonly string[]): { bytes: number; count: number } => {
  let bytes = 0;
  let count = 0;
  for (const path of paths) {
    let facts;
    try {
      facts = lstatSync(path);
    } catch {
      continue; // gone meanwhile: nothing to weigh
    }
    if (facts.isDirectory()) {
      const tally = walk(path);
      bytes += tally.bytes;
      count += tally.files.length;
    } else {
      bytes += facts.isFile() ? facts.size : 0;
      count += 1;
    }
  }
  return { bytes, count };
};

/** The sha256 of `file`, or undefined when it cannot be read. */
export const sha256Of = (file: string): string | undefined => {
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

/** Removes empty folders below `folder` bottom up, and `folder` itself when nothing is left in it. */
export const pruneEmpty = (folder: string): void => {
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return; // gone already
  }
  for (const entry of entries) {
    if (entry.isDirectory()) pruneEmpty(join(folder, entry.name));
  }
  try {
    rmdirSync(folder); // only an empty folder goes
  } catch {
    // not empty: it stays with what is in it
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
