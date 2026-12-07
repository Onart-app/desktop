/**
 * Writes an entry into the seed, `adapters/comfy-template/seed/catalog.json`: the one data file of the shipped
 * entries and their thumbnails, formatted the way prettier checks it. The hand-written `entries/<id>/review.json` stays a folder.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { format, resolveConfig } from 'prettier';

import type { TemplateEntry } from '../../packages/contracts/src/index.ts';

/** The package folder under the repo root. */
const packageDir = (repoDir: string): string => join(repoDir, 'adapters', 'comfy-template');

/** The entry folder of an id. */
export const entryDir = (repoDir: string, id: string): string =>
  join(packageDir(repoDir), 'entries', id);

/** JSON text formatted by the repo's prettier config, so `prettier --check` passes on what the importer writes. */
export async function prettyJson(file: string, value: unknown): Promise<string> {
  const config = await resolveConfig(file);
  return format(JSON.stringify(value), { ...config, parser: 'json', filepath: file });
}

/** Writes one JSON file, creating its folder. */
export async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(join(file, '..'), { recursive: true });
  await writeFile(file, await prettyJson(file, value));
}

/** The thumbnail file: the WebP as base64, with its type. */
export interface ThumbFile {
  readonly mime: 'image/webp';
  readonly base64: string;
}

/** One catalog entry of the seed with its shipped thumbnail. */
export interface SeedEntry {
  readonly entry: TemplateEntry;
  /** Absent for a template the index has no picture of. */
  readonly thumb?: ThumbFile;
}

/** The seed file as it lies on disk: the last built catalog's entries, in id order. */
export interface SeedFile {
  readonly entries: readonly SeedEntry[];
}

/** The data file of the shipped entries (`seed/catalog.json`); `src/entries.ts` imports it, so the bundle needs no file access. */
const seedPath = (repoDir: string): string => join(packageDir(repoDir), 'seed', 'catalog.json');

/** The seed as committed; empty when the file is not there. */
export async function readSeed(repoDir: string): Promise<SeedFile> {
  try {
    return JSON.parse(await readFile(seedPath(repoDir), 'utf8')) as SeedFile;
  } catch {
    return { entries: [] }; // no file yet: the first write makes it
  }
}

/** Writes the seed with its entries in id order, then graph hash, formatted the way prettier checks it. */
export async function writeSeed(repoDir: string, entries: readonly SeedEntry[]): Promise<void> {
  const order = (one: SeedEntry): string => `${one.entry.manifest.id}/${one.entry.graphSha256}`;
  await writeJson(seedPath(repoDir), {
    entries: entries.toSorted((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0)),
  });
}

/** Puts `entry` into the seed in place of the one with its id and graph hash; returns the ids the seed lists. */
export async function putSeedEntry(repoDir: string, one: SeedEntry): Promise<string[]> {
  const { entries } = await readSeed(repoDir);
  const same = (other: SeedEntry): boolean =>
    other.entry.manifest.id === one.entry.manifest.id &&
    other.entry.graphSha256 === one.entry.graphSha256;
  const next = [...entries.filter((other) => !same(other)), one];
  await writeSeed(repoDir, next);
  return [...new Set(next.map((other) => other.entry.manifest.id))].sort();
}

/** A committed entry of an id (the last by graph hash when the seed holds more than one) as parsed JSON, or `undefined`. */
export async function readEntryJson(repoDir: string, id: string): Promise<unknown> {
  const { entries } = await readSeed(repoDir);
  return entries.findLast((one) => one.entry.manifest.id === id)?.entry;
}
