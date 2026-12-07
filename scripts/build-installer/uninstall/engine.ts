/**
 * What the engines' folders hold that Onart put there, by its own records: a ComfyUI home's install record (and the files the
 * install copied or checked out unchanged), a build stopped half-way by its work mark, and a llama.cpp build by its marker. A file
 * no record names (his notes, his pictures in ComfyUI's output, a node pack he added) is never listed.
 */
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

import { asObject, asString, holds, isBelow, readJson, sha256Of, walk } from './files.ts';

import type { Json } from './files.ts';

const LLAMA_MARKER = '.onart-llama.json';
const WORK_MARKER = '.onart-work.json';
const INSTALL_RECORD = 'install.json';
/** The folder names of a ComfyUI home and of a llama.cpp build in an engines' root. */
export const COMFY_HOME = /^comfy(-v.+)?$/i;
export const LLAMA_FOLDER = /^llama(-b\d+)?$/i;
/** The folders of the engine home the install makes and nothing else does. */
const HOME_OWN = ['.venv', 'python', 'cache', '.uv-cache'] as const;
const HOME_OWN_FILES = [
  'extra_model_paths.yaml',
  'node-list.json',
  'install.lock',
  WORK_MARKER,
] as const;

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? (value as unknown[]) : []);

/** The entries the install record names: the home's own folders and files, the files it lists and its node packs. */
const recordEntries = (home: string, record: Json): string[] => [
  ...HOME_OWN.map((name) => join(home, name)),
  ...HOME_OWN_FILES.map((name) => join(home, name)),
  ...listOf(record.files).flatMap((file) => {
    const name = asString(file);
    return name === undefined ? [] : [isAbsolute(name) ? name : join(home, name)];
  }),
  ...listOf(record.packs).flatMap((pack) => {
    const name = asString(asObject(pack)?.name);
    return name === undefined ? [] : [join(home, 'custom_nodes', name)];
  }),
];

/** The files the install copied from the app's resources (`resources`), where they still hold the same bytes. */
const copiedEntries = (home: string, resources: string): string[] =>
  walk(resources).files.flatMap((file) => {
    const mine = join(home, relative(resources, file));
    const sha = sha256Of(file);
    return sha !== undefined && holds(mine, lstatSync(file).size, sha) ? [mine] : [];
  });

/** The checkout's files of the pinned list (`files/<commit12>.json` of the resources) that nobody changed. */
const checkoutEntries = (home: string, resources: string, record: Json): string[] => {
  const commit = asString(asObject(record.comfyui)?.commit);
  if (commit === undefined) return [];
  const list = asObject(readJson(join(resources, 'files', `${commit.slice(0, 12)}.json`)));
  if (list?.commit !== commit) return [];
  return listOf(list.files).flatMap((file) => {
    const item = asObject(file);
    const path = asString(item?.path);
    const sha = asString(item?.sha256);
    const size = item?.size;
    if (path === undefined || sha === undefined || typeof size !== 'number') return [];
    const mine = join(home, 'ComfyUI', ...path.split('/'));
    return holds(mine, size, sha) ? [mine] : [];
  });
};

/**
 * The ComfyUI home at `home`: what the install put there, by its record (which goes last); a build stopped before its record goes
 * whole when it carries our work mark. Undefined when it is no build of ours.
 */
export const engineEntries = (home: string, resources: string): string[] | undefined => {
  const record = asObject(readJson(join(home, INSTALL_RECORD)));
  if (record === undefined) {
    return existsSync(join(home, WORK_MARKER))
      ? readdirSync(home).map((name) => join(home, name))
      : undefined;
  }
  if (asObject(record.paths) === undefined) return undefined;
  const bytecode = walk(join(home, 'ComfyUI')).files.filter((file) =>
    file.includes(`${sep}__pycache__${sep}`),
  );
  const entries = [
    ...recordEntries(home, record),
    ...copiedEntries(home, resources),
    ...checkoutEntries(home, resources, record),
    ...bytecode,
    join(home, INSTALL_RECORD),
  ];
  return entries.filter((entry, index) => existsSync(entry) && entries.indexOf(entry) === index);
};

/** The files a llama.cpp build folder's marker lists (or the whole folder for an older marker); undefined for a folder that is not ours. */
export const llamaEntries = (folder: string): string[] | undefined => {
  const marker = asObject(readJson(join(folder, LLAMA_MARKER)));
  if (marker === undefined || typeof marker.build !== 'number') return undefined;
  if (!Array.isArray(marker.files)) return [folder];
  const files = listOf(marker.files).flatMap((name) => {
    const text = asString(name);
    return text === undefined ? [] : [join(folder, text)];
  });
  return [...files.filter((file) => isBelow(folder, file)), join(folder, LLAMA_MARKER)];
};
