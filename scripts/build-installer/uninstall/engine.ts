/**
 * What the engines' folders hold that Onart put there, by its own records: a ComfyUI home's install record (and the files the
 * install copied or checked out unchanged), a build stopped half-way by its work mark, and a llama.cpp build by its marker. A file
 * no record names (his notes, his pictures in ComfyUI's output, a node pack he added) is never listed.
 */
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { isAbsolute, join, sep } from 'node:path';

import { asObject, asString, hasSize, holds, isBelow, readJson, walk } from './files.ts';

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

/**
 * What the install copies from the app's resources into a home, by name: the requirements and the locks (one per torch build, with
 * the overrides folder), the launcher, the constraints, the model paths template and our node pack, which goes whole with the
 * bytecode the engine writes into it. A build made by an older app holds older copies of these, so they are named, never matched
 * by their bytes. The test pins the list to the install's own.
 */
export const OWN_NAMES = [
  'requirements.in',
  'requirements.lock',
  'requirements.cu126.lock',
  'requirements.rocm.lock',
  'requirements.xpu.lock',
  'requirements.cpu.lock',
  'requirements.files.json',
  'requirements.cu126.files.json',
  'requirements.rocm.files.json',
  'requirements.xpu.files.json',
  'requirements.cpu.files.json',
  'python-archive.json',
  'torch-overrides',
  'build-constraints.txt',
  'launch.py',
  'model-paths.template.yaml',
  join('custom_nodes', 'onart_ops'),
] as const;

/** The home's own copies of the engine files, by name (the ones that are there are listed when the entries are collected). */
const ownEntries = (home: string): string[] => OWN_NAMES.map((name) => join(home, name));

/**
 * The checkout's files of the pinned list (`files/<commit12>.json` of the resources) that nobody changed: by size when `verify` is
 * off (the page's count, which reads nothing), by the bytes when it is on (the removal).
 */
const checkoutEntries = (
  home: string,
  resources: string,
  record: Json,
  verify: boolean,
): string[] => {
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
    return (verify ? holds(mine, size, sha) : hasSize(mine, size)) ? [mine] : [];
  });
};

/** Whether `path` is a folder (a link to one is not: it is removed, never followed). */
const isFolder = (path: string): boolean => {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false; // gone meanwhile: no folder
  }
};

/** `entries` without those that lie inside another entry that is a folder: a folder goes whole, and is weighed once. */
const outermost = (entries: readonly string[]): string[] => {
  const folders = entries.filter((entry) => isFolder(entry));
  return entries.filter((entry) => !folders.some((folder) => isBelow(folder, entry)));
};

/** The bytecode the engine's run wrote below a home's checkout. */
const bytecodeOf = (home: string): string[] =>
  walk(join(home, 'ComfyUI')).files.filter((file) => file.includes(`${sep}__pycache__${sep}`));

/**
 * A home with no record and no work mark that still holds our node pack: an install an older app left before it wrote its record.
 * Only what the install makes or copies, by name, goes; the checkout, which no record proves unchanged, and his files stay.
 */
const unrecordedEntries = (home: string): string[] | undefined =>
  existsSync(join(home, 'custom_nodes', 'onart_ops'))
    ? outermost(
        [
          ...HOME_OWN.map((name) => join(home, name)),
          ...HOME_OWN_FILES.map((name) => join(home, name)),
          ...ownEntries(home),
          ...bytecodeOf(home),
        ].filter((entry) => existsSync(entry)),
      )
    : undefined;

/**
 * The ComfyUI home at `home`: what the install put there, by its record and by the names it copies; a build stopped before its
 * record goes whole when it carries our work mark, and one an older app left with neither still gives up what we copied into it.
 * The record goes last. Undefined when it is no build of ours. `verify` reads each checkout file to prove it unchanged; the page's
 * count passes false and reads none, so a large engine lists at once.
 */
export const engineEntries = (
  home: string,
  resources: string,
  verify = true,
): string[] | undefined => {
  const record = asObject(readJson(join(home, INSTALL_RECORD)));
  if (record === undefined) {
    return existsSync(join(home, WORK_MARKER))
      ? readdirSync(home).map((name) => join(home, name))
      : unrecordedEntries(home);
  }
  if (asObject(record.paths) === undefined) return undefined;
  const entries = [
    ...recordEntries(home, record),
    ...ownEntries(home),
    ...checkoutEntries(home, resources, record, verify),
    ...bytecodeOf(home),
    join(home, INSTALL_RECORD),
  ];
  return outermost([...new Set(entries)].filter((entry) => existsSync(entry)));
};

/** Whether `folder` still holds the record of an engine build of ours or a llama.cpp build's marker: a build that stays. */
export const holdsBuild = (folder: string): boolean =>
  [INSTALL_RECORD, WORK_MARKER, LLAMA_MARKER].some((name) => existsSync(join(folder, name)));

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
