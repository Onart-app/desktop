/**
 * What the uninstaller offers to remove, and the removal of what the user ticked: the one script behind the uninstall wizard's
 * list page. The installer ships this folder as `resources\uninstall` and `uninstall-page.nsh` runs `offer.ts` with the bundled
 * `node.exe`; it imports nothing beyond `node:` and its own folder, so Node runs it straight from the install folder.
 *
 *   node offer.ts list  --install <dir> --out <file>
 *   node offer.ts apply --install <dir> --keys-file <file>
 *
 * `list` writes the rows (a UTF-16 file with a byte order mark, which NSIS reads); `apply` computes the offer again and removes
 * exactly the offered rows whose key is ticked, never a path it was handed. An item is offered only when a record of Onart's own
 * says Onart brought it: the engine's install record and work mark, the llama.cpp marker, the LoRA, language-model and helper
 * origin tables of the studio's database (matched by the sha256 the hash caches keep for a file that has not changed) and the
 * catalog's pinned hashes for the image models. A file with no such record, the gallery, the data folder and a folder another copy
 * of Onart still uses are never offered, so no tick can reach them.
 * Exit codes: 0 done, 1 refused or failed (the message on stderr). The process always ends by an explicit exit, never by waiting
 * for its event loop to drain.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  absolute,
  isBelow,
  keyOf,
  pruneEmpty,
  same,
  subfolders,
  touches,
  walk,
  weigh,
} from './files.ts';
import { COMFY_HOME, LLAMA_FOLDER, engineEntries, llamaEntries } from './engine.ts';
import {
  ENGINES_ROOT_RECORD,
  MODELS_ROOT_RECORD,
  hashRecords,
  knownHash,
  otherCopies,
  pinnedHashes,
  placesOf,
  readOrigins,
} from './records.ts';

import type { Env, Origins, OtherCopy, Places } from './records.ts';

export type { Env, Places } from './records.ts';

/** The groups of the page, in the order it shows them. */
export type OfferGroup = 'engine' | 'model' | 'cache';

/** What a row is; the installer's words are picked by it. */
export type OfferId =
  | 'engineComfy'
  | 'engineOld'
  | 'engineLlama'
  | 'modelDiffusion'
  | 'modelLora'
  | 'modelLlm'
  | 'modelHelper'
  | 'cache';

type ModelId = Extract<OfferId, `model${string}`>;

/** One row of the page. */
export interface OfferItem {
  /** Unique among the rows; what `apply` is given. */
  readonly key: string;
  readonly id: OfferId;
  readonly group: OfferGroup;
  /** The folder the row lives in, as shown. */
  readonly where: string;
  readonly bytes: number;
  readonly count: number;
  /** The folder of another copy of Onart that still uses this: the row has no tick and `apply` never takes it. */
  readonly keptBy: string | undefined;
  /** The files and folders a tick removes, each below `root`. */
  readonly paths: readonly string[];
  /** The folder every path lies in; empty folders below it are pruned after the removal (never `root` itself unless empty too). */
  readonly root: string;
}

/** The facts every row is judged by: the places, and the other copies that share the engines' root or the models folder. */
interface Seen {
  readonly places: Places;
  readonly engineSharers: readonly OtherCopy[];
  readonly modelUsers: readonly OtherCopy[];
}

/** The paths nothing is ever removed from, nor any folder that holds one: the gallery, every project folder, the install folder. */
const guarded = (places: Places): string[] => [
  places.gallery,
  places.install,
  ...places.projectRoots,
  join(places.dataDir, 'studio.db'),
  places.config,
];

/** `paths` without the entries that touch a guarded path or lie outside `root`. */
const clean = (places: Places, root: string, paths: readonly string[]): string[] =>
  paths.filter(
    (path) => isBelow(root, path) && !guarded(places).some((protect) => touches(path, protect)),
  );

type RowBase = Omit<OfferItem, 'bytes' | 'count' | 'paths'>;

/** The row for `paths` below its root, or none when nothing is left to remove. */
const itemOf = (places: Places, base: RowBase, paths: readonly string[]): OfferItem[] => {
  const own = clean(places, base.root, paths);
  const { bytes, count } = weigh(own);
  return own.length === 0 ? [] : [{ ...base, bytes, count, paths: own }];
};

/** ComfyUI's homes: the one in force and the other builds in the engines' root; one another copy names is kept. */
const comfyItems = ({ places, engineSharers }: Seen): OfferItem[] => {
  const resources = join(places.install, 'resources', 'engine');
  const builds = subfolders(places.enginesDir)
    .filter((name) => COMFY_HOME.test(name))
    .map((name) => join(places.enginesDir, name));
  const homes = [places.engineHome, ...builds].filter(
    (home, index, all) => all.findIndex((other) => same(other, home)) === index,
  );
  return homes.flatMap((home) => {
    const entries = engineEntries(home, resources);
    if (entries === undefined) return [];
    const keptBy = engineSharers.find((other) => {
      const named = absolute(other.paths.engine);
      return named !== undefined && same(named, home);
    })?.folder;
    const id = same(home, places.engineHome) ? 'engineComfy' : 'engineOld';
    return itemOf(
      places,
      { key: `engine:${keyOf(home)}`, id, group: 'engine', where: home, root: home, keptBy },
      entries,
    );
  });
};

/** llama.cpp's builds: the root's, which every copy that lists itself in it runs, so any other copy keeps all of it. */
const llamaItem = ({ places, engineSharers }: Seen): OfferItem[] => {
  const entries = subfolders(places.enginesDir)
    .filter((name) => LLAMA_FOLDER.test(name))
    .flatMap((name) => llamaEntries(join(places.enginesDir, name)) ?? []);
  const base = {
    key: 'engine:llama',
    id: 'engineLlama',
    group: 'engine',
    where: places.enginesDir,
    root: places.enginesDir,
    keptBy: engineSharers[0]?.folder,
  } as const;
  return itemOf(places, base, entries);
};

/** Which kind of download a recorded hash is, by the origin tables and the catalog's pins; none for a file of his. */
const kindOf = (
  origins: Origins,
  pinned: ReadonlySet<string>,
  sha: string,
): ModelId | undefined => {
  if (origins.lora.has(sha)) return 'modelLora';
  if (origins.llm.has(sha)) return 'modelLlm';
  if (origins.helper.has(sha)) return 'modelHelper';
  return pinned.has(sha) ? 'modelDiffusion' : undefined;
};

/**
 * The models Onart downloaded, one row a kind. A copy that uses the folder (the one its config names, else the models folder beside
 * its data folder, the installed and the repo's layout alike) keeps every row.
 */
const modelItems = (
  { places, modelUsers }: Seen,
  origins: Origins,
  scriptDir: string,
): OfferItem[] => {
  if (!origins.known || !existsSync(places.modelsRoot)) return [];
  const records = hashRecords(places.dataDir);
  const pinned = pinnedHashes(join(scriptDir, 'pinned-sha256.json'));
  const by: Record<ModelId, string[]> = {
    modelDiffusion: [],
    modelLlm: [],
    modelLora: [],
    modelHelper: [],
  };
  for (const file of walk(places.modelsRoot).files) {
    const sha = knownHash(records, file);
    const kind = sha === undefined ? undefined : kindOf(origins, pinned, sha);
    if (kind !== undefined) by[kind].push(file);
  }
  const keptBy = modelUsers.find((other) =>
    touches(absolute(other.paths.models) ?? join(other.folder, 'models'), places.modelsRoot),
  )?.folder;
  return (Object.keys(by) as ModelId[]).flatMap((id) =>
    itemOf(
      places,
      {
        key: `model:${id}`,
        id,
        group: 'model',
        where: places.modelsRoot,
        root: places.modelsRoot,
        keptBy,
      },
      by[id],
    ),
  );
};

/** The caches the studio rebuilds: previews, logs and downloaded updates, unless a moved engine or models folder lies there. */
const cacheItem = ({ places }: Seen): OfferItem[] => {
  const folders = ['cache', 'logs', 'updates']
    .map((name) => join(places.dataDir, name))
    .filter(
      (folder) =>
        existsSync(folder) &&
        ![places.modelsRoot, places.engineHome, places.enginesDir].some((other) =>
          touches(folder, other),
        ),
    );
  const base = {
    key: 'cache',
    id: 'cache',
    group: 'cache',
    where: places.dataDir,
    root: places.dataDir,
    keptBy: undefined,
  } as const;
  return itemOf(places, base, folders);
};

/** Everything the page can offer for the install folder `install`; `scriptDir` holds `pinned-sha256.json`. */
export const offerOf = async (
  install: string,
  env: Env,
  scriptDir: string = import.meta.dirname,
): Promise<{ places: Places; items: OfferItem[] } | undefined> => {
  const base = placesOf(install, env);
  if (base === undefined) return undefined;
  const origins = await readOrigins(join(base.dataDir, 'studio.db'));
  const places: Places = { ...base, projectRoots: origins.projectRoots };
  const engineSharers = otherCopies(
    places.config,
    [places.enginesDir, dirname(places.engineHome)],
    ENGINES_ROOT_RECORD,
  );
  const seen: Seen = {
    places,
    engineSharers,
    modelUsers: [
      ...engineSharers,
      ...otherCopies(places.config, [places.modelsRoot], MODELS_ROOT_RECORD),
    ],
  };
  const items = [
    ...comfyItems(seen),
    ...llamaItem(seen),
    ...modelItems(seen, origins, scriptDir),
    ...cacheItem(seen),
  ];
  return { places, items };
};

/** The fields of a row in the page's file, one per line, in this order. */
export const ROW_FIELDS = 7;

/**
 * The rows as the installer's page reads them: a UTF-16 text with a byte order mark, {@link ROW_FIELDS} lines to a row (the key, what
 * it is, its group, its size in KB, its file count, the folder of the copy that keeps it, and a build's folder name), the lines
 * NSIS reads one by one.
 */
export const rowsText = (items: readonly OfferItem[]): Buffer => {
  const lines = items.flatMap((item) =>
    [
      item.key,
      item.id,
      item.group,
      String(Math.ceil(item.bytes / 1024)),
      String(item.count),
      item.keptBy ?? '',
      item.id === 'engineOld' ? basename(item.where) : '',
    ].map((cell) => cell.replace(/[\r\n]+/g, ' ')),
  );
  return Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from(lines.map((line) => `${line}\r\n`).join(''), 'utf16le'),
  ]);
};

/** The ticked keys of a file the page wrote: one a line, UTF-16 with a byte order mark (NSIS) or plain UTF-8. */
export const keysOf = (bytes: Buffer): string[] =>
  (bytes[0] === 0xff && bytes[1] === 0xfe
    ? bytes.subarray(2).toString('utf16le')
    : bytes.toString('utf8')
  )
    .split(/\r?\n/)
    .filter((line) => line !== '');

/**
 * Removes the offered rows whose key is in `keys`, except a row another copy keeps. The rows are computed again here; a key that
 * is not an offered row removes nothing. Returns the keys that were removed.
 */
export const applyOffer = async (
  install: string,
  env: Env,
  keys: readonly string[],
  scriptDir?: string,
): Promise<string[]> => {
  if (keys.length === 0) return [];
  const offer = await offerOf(install, env, scriptDir);
  if (offer === undefined) return [];
  const removed: string[] = [];
  for (const item of offer.items) {
    if (!keys.includes(item.key) || item.keptBy !== undefined) continue;
    for (const path of clean(offer.places, item.root, item.paths)) {
      rmSync(path, { recursive: true, force: true }); // a link is removed, never followed
    }
    pruneEmpty(item.root);
    removed.push(item.key);
  }
  return removed;
};

/** The command line: `list` or `apply`; returns what the run says on stdout. */
const main = async (): Promise<string> => {
  const [command, ...rest] = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const at = rest.indexOf(`--${name}`);
    return at === -1 ? undefined : rest[at + 1];
  };
  const install = flag('install');
  if (install === undefined || !isAbsolute(install)) {
    throw new Error('--install <absolute folder> is needed');
  }
  if (command === 'list') {
    const out = flag('out');
    if (out === undefined) throw new Error('--out <file> is needed');
    const offer = await offerOf(install, process.env);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, rowsText(offer?.items ?? []));
    return '';
  }
  if (command === 'apply') {
    const keysFile = flag('keys-file');
    const keys = keysFile === undefined ? [] : keysOf(readFileSync(keysFile));
    const removed = await applyOffer(install, process.env, keys);
    return `${removed.join('\n')}\n`;
  }
  throw new Error('usage: offer.ts list|apply --install <folder> …');
};

/**
 * Says `text` on the stream `fd` and ends the process with `code`. The write is a plain synchronous one, so no stream object is
 * left holding the pipe the installer reads, and the exit is explicit: the uninstaller never waits on a handle this script forgot.
 */
const finish = (code: number, fd: 1 | 2, text: string): never => {
  try {
    if (text !== '') writeSync(fd, text);
  } catch {
    // a closed or full pipe loses only the log line; the work is done and the exit code says how it went
  }
  process.exit(code);
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    finish(0, 1, await main());
  } catch (error) {
    finish(1, 2, `${error instanceof Error ? error.message : String(error)}\n`);
  }
}
