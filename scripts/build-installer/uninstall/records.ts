/**
 * What the uninstall wizard's script reads of Onart's own records: where the studio's places are (the pointer and the config), the
 * origin tables of its database, the hash caches, the catalog's pinned hashes and the records that list the other copies of Onart
 * sharing a folder. It only reads.
 */
import { existsSync, lstatSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { absolute, asObject, asString, keyOf, readJson, same } from './files.ts';

import type { Json } from './files.ts';
import type { DatabaseSync } from 'node:sqlite';

/** The engines' root record's file, which every copy that shares the root lists its config in. */
export const ENGINES_ROOT_RECORD = '.onart-engines-root.json';
/** The models folder's record's file, which every copy that uses the folder lists its config in at each start. */
export const MODELS_ROOT_RECORD = '.onart-models-root.json';
const POINTER_FILE = 'onart-data.json';

/** The studio's places as the records name them. */
export interface Places {
  readonly install: string;
  readonly dataDir: string;
  readonly config: string;
  readonly gallery: string;
  readonly projectRoots: readonly string[];
  readonly engineHome: string;
  readonly enginesDir: string;
  readonly modelsRoot: string;
}

/** The environment the script reads: the user's folder, where the default root lies. */
export interface Env {
  readonly USERPROFILE?: string | undefined;
}

/**
 * The data folder the pointer names (`{root}` or an earlier build's `{dataDir}`), else an earlier build's `<install>\data`, else
 * `<home>\Onart\data`; undefined without a user folder.
 */
const dataDirOf = (install: string, env: Env): string | undefined => {
  const pointer = asObject(readJson(join(install, POINTER_FILE)));
  const root = absolute(pointer?.root);
  if (root !== undefined) return join(root, 'data');
  const named = absolute(pointer?.dataDir);
  if (named !== undefined) return named;
  const earlier = join(install, 'data');
  if (existsSync(earlier)) return earlier;
  return env.USERPROFILE === undefined ? undefined : resolve(env.USERPROFILE, 'Onart', 'data');
};

/**
 * The studio's places: its data folder ({@link dataDirOf}) and from its config the gallery, the engine and the models folder.
 * Undefined when no data folder is there. The project folders come from the database ({@link readOrigins}).
 */
export const placesOf = (install: string, env: Env): Places | undefined => {
  const dataDir = dataDirOf(install, env);
  if (dataDir === undefined || !existsSync(dataDir)) return undefined;
  const config = join(dataDir, 'config.json');
  const paths = asObject(asObject(readJson(config))?.paths);
  const beside = dirname(resolve(dataDir));
  const engine = absolute(paths?.engine);
  const engineHome = engine ?? join(beside, 'engine');
  return {
    install: resolve(install),
    dataDir: resolve(dataDir),
    config,
    gallery: absolute(paths?.gallery) ?? join(dataDir, 'projects'),
    projectRoots: [],
    engineHome,
    enginesDir: engine === undefined ? engineHome : dirname(engineHome),
    modelsRoot: absolute(paths?.models) ?? join(beside, 'models'),
  };
};

/** The records of the database the model rows rest on, and every project's folder (the gallery's or elsewhere). */
export interface Origins {
  readonly lora: ReadonlySet<string>;
  readonly llm: ReadonlySet<string>;
  readonly helper: ReadonlySet<string>;
  readonly projectRoots: readonly string[];
  /** True when the database was read: without it no model is offered. */
  readonly known: boolean;
}

/** Opens the studio's database read-only, or undefined when it cannot be read. */
const openDatabase = async (file: string): Promise<DatabaseSync | undefined> => {
  if (!existsSync(file)) return undefined;
  try {
    const sqlite = await import('node:sqlite');
    return new sqlite.DatabaseSync(file, { readOnly: true });
  } catch {
    return undefined; // a database that will not open proves no origin
  }
};

/** One column of every row of `sql`, as text; empty for a table that is not there. */
const column = (db: DatabaseSync, sql: string, name: string): string[] => {
  try {
    return db
      .prepare(sql)
      .all()
      .flatMap((row) => {
        const value = (row as Json)[name];
        return typeof value === 'string' ? [value] : [];
      });
  } catch {
    return []; // an older database without the table lists nothing
  }
};

/** The origin tables and the project folders of the studio's database `file`. */
export const readOrigins = async (file: string): Promise<Origins> => {
  const db = await openDatabase(file);
  if (db === undefined) {
    return { lora: new Set(), llm: new Set(), helper: new Set(), projectRoots: [], known: false };
  }
  try {
    return {
      projectRoots: column(db, 'SELECT output_root FROM projects', 'output_root'),
      lora: new Set(column(db, 'SELECT sha256 FROM lora_origins', 'sha256')),
      llm: new Set(column(db, 'SELECT sha256 FROM llm_origins', 'sha256')),
      // a file the user placed himself (source `local`) is his, whatever table it is listed in
      helper: new Set(
        column(db, "SELECT sha256 FROM helper_origins WHERE source <> 'local'", 'sha256'),
      ),
      known: true,
    };
  } finally {
    db.close();
  }
};

/** What a hash cache keeps of a file: its size, time and sha256 then. */
export interface HashRecord {
  readonly size: number;
  readonly mtime: number;
  readonly sha: string;
}

/** The hash caches the studio keeps next to its data: the path (lower-cased) to the size, time and sha256 a file had. */
export const hashRecords = (dataDir: string): Map<string, HashRecord> => {
  const found = new Map<string, HashRecord>();
  for (const name of ['loras.json', 'llm.json', 'models.json']) {
    const files = asObject(asObject(readJson(join(dataDir, 'cache', name)))?.files);
    for (const [path, value] of Object.entries(files ?? {})) {
      const record = asObject(value);
      const sha = asString(record?.sha256);
      const { sizeBytes: size, mtimeMs: mtime } = record ?? {};
      if (typeof size === 'number' && typeof mtime === 'number' && sha !== undefined) {
        found.set(keyOf(path), { size, mtime, sha });
      }
    }
  }
  return found;
};

/** The sha256 the hash caches keep for `file` while it still has the size and time it had then; undefined for a file they do not know. */
export const knownHash = (
  records: ReadonlyMap<string, HashRecord>,
  file: string,
): string | undefined => {
  const record = records.get(keyOf(file));
  if (record === undefined) return undefined;
  try {
    const facts = lstatSync(file);
    const unchanged =
      facts.isFile() && facts.size === record.size && Math.abs(facts.mtimeMs - record.mtime) < 1;
    return unchanged ? record.sha : undefined;
  } catch {
    return undefined; // a file that went meanwhile is none
  }
};

/** The sha256 the catalog pins for the image models, from `pinned-sha256.json` (`file`). */
export const pinnedHashes = (file: string): ReadonlySet<string> => {
  const list = readJson(file);
  return new Set(Array.isArray(list) ? (list as unknown[]).flatMap((x) => asString(x) ?? []) : []);
};

/** Another copy of Onart a record lists: its config file, the folder it stands in, and the `paths` its config names. */
export interface OtherCopy {
  readonly config: string;
  readonly folder: string;
  readonly paths: Json;
}

/**
 * The other copies of Onart the records in `roots` list (`record` is the file name): each config listed that is still there, except
 * this studio's own (`own`).
 */
export const otherCopies = (own: string, roots: readonly string[], record: string): OtherCopy[] => {
  const seen = new Set<string>();
  const others: OtherCopy[] = [];
  for (const root of roots) {
    const listed = asObject(readJson(join(root, record)))?.configs;
    for (const entry of Array.isArray(listed) ? (listed as unknown[]) : []) {
      const file = absolute(entry);
      if (file === undefined || seen.has(keyOf(file)) || same(file, own) || !existsSync(file)) {
        continue;
      }
      seen.add(keyOf(file));
      others.push({
        config: file,
        folder: dirname(dirname(file)),
        paths: asObject(asObject(readJson(file))?.paths) ?? {},
      });
    }
  }
  return others;
};
