/**
 * What the uninstall wizard's script reads of Onart's own records: where the studio's places are (the pointer and the config), the
 * origin tables of its database (what the studio downloaded), the hash caches and the records that list the other copies of Onart
 * sharing a folder. It only reads.
 */
import { existsSync, lstatSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { absolute, asObject, asString, keyOf, readJson, same } from './files.ts';

import type { Json } from './files.ts';
import type { DatabaseSync } from 'node:sqlite';

/** The engines' root record's file, which every copy that shares the root lists its config in. */
export const ENGINES_ROOT_RECORD = '.onart-engines-root.json';
/** The models folder's record's file, which every copy that uses the folder lists its config in at each start. */
export const MODELS_ROOT_RECORD = '.onart-models-root.json';
/** The data folder pointer the app keeps in the install folder. */
export const POINTER_FILE = 'onart-data.json';
/**
 * The file Onart writes into a folder it made (`OWNED_FOLDER_FILE` of `packages/infra/src/files/owned-folder.ts`, whose test pins
 * the two names equal): a folder that holds it goes whole, any other loses only what Onart's records name.
 */
export const MADE_MARKER = '.onart-made.json';

/** Whether `folder` holds the marker of a folder Onart made: a file whose JSON has the time it was made. */
export const isMarked = (folder: string): boolean =>
  asString(asObject(readJson(join(folder, MADE_MARKER)))?.made) !== undefined;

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
 * The Onart folder's program folder (`PROGRAM_FOLDER` of `packages/contracts/src/install-folders.ts`, whose name the uninstall test
 * pins equal): a program installed in it keeps its data in `<Onart folder>\data`.
 */
export const PROGRAM_FOLDER = 'app';

/** The studio's database (the shell's `STUDIO_DATABASE`, whose name the uninstall test pins equal). */
export const STUDIO_DATABASE = 'studio.db';

/**
 * The installer's handoff a fresh install leaves in the program's `resources` until the first start (`INSTALL_FOLDERS_FILE` of
 * `packages/contracts/src/install-folders.ts`, whose name the uninstall test pins equal).
 */
export const INSTALL_FOLDERS_FILE = 'install-folders.json';

/**
 * The data folder of a program in `<Onart folder>\app` with no pointer: the Onart folder's `data` when it holds the studio or the
 * handoff is still there, else `<home>\Onart\data` when it holds the studio (an earlier build's data kept by an update), else the
 * Onart folder's `data`.
 */
const programDataDir = (install: string, onart: string, env: Env): string => {
  const own = join(onart, 'data');
  if (existsSync(join(own, STUDIO_DATABASE))) return own;
  if (existsSync(join(install, 'resources', INSTALL_FOLDERS_FILE))) return own;
  const old = env.USERPROFILE === undefined ? undefined : resolve(env.USERPROFILE, 'Onart', 'data');
  return old !== undefined && existsSync(join(old, STUDIO_DATABASE)) ? old : own;
};

/**
 * The data folder the pointer names (`{root}` or an earlier build's `{dataDir}`), else an earlier build's `<install>\data`, else
 * for a program in `<Onart folder>\app` its {@link programDataDir}, else `<home>\Onart\data`; undefined without a user folder.
 * The shell's `resolveDataFolder` finds the same folder.
 */
const dataDirOf = (install: string, env: Env): string | undefined => {
  const pointer = asObject(readJson(join(install, POINTER_FILE)));
  const root = absolute(pointer?.root);
  if (root !== undefined) return join(root, 'data');
  const named = absolute(pointer?.dataDir);
  if (named !== undefined) return named;
  const earlier = join(install, 'data');
  if (existsSync(earlier)) return earlier;
  const onart = dirname(resolve(install));
  if (basename(install).toLowerCase() === PROGRAM_FOLDER && dirname(onart) !== onart) {
    return programDataDir(install, onart, env);
  }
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

/** A frame the database lists: the folder of its project and the files its record names (the picture and its sidecar). */
export interface FrameRecord {
  readonly root: string;
  readonly files: readonly string[];
}

/** The Windows paths of the picture and the sidecar a frame's stored body names; none for a body that names none. */
const recordedFiles = (data: unknown): string[] => {
  if (typeof data !== 'string') return [];
  try {
    const files = asObject(asObject(JSON.parse(data) as Json)?.files);
    return ['image', 'sidecar'].flatMap((role) => absolute(asObject(files?.[role])?.win) ?? []);
  } catch {
    return []; // a body that will not parse names no file, so none of its folder is taken
  }
};

/**
 * The key of a downloaded image-model file in {@link Origins.model}: its sha256 and its path under the models folder (`/` between
 * segments), folded to lower case as Windows compares it.
 */
export const modelKey = (sha: string, path: string): string => `${sha}/${path.toLowerCase()}`;

/** The records of the database the rows rest on: the model origins, every project's folder and every frame it lists. */
export interface Origins {
  readonly lora: ReadonlySet<string>;
  readonly llm: ReadonlySet<string>;
  readonly helper: ReadonlySet<string>;
  /** The image-model files the studio downloaded, by {@link modelKey}. */
  readonly model: ReadonlySet<string>;
  readonly projectRoots: readonly string[];
  readonly frames: readonly FrameRecord[];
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

/** Every frame of the database with its project's folder; none for an older database without the tables. */
const frameRecords = (db: DatabaseSync): FrameRecord[] => {
  try {
    return db
      .prepare(
        'SELECT p.output_root AS root, f.data AS data FROM frames f JOIN projects p ON p.id = f.project_id',
      )
      .all()
      .flatMap((row) => {
        const { root, data } = row as Json;
        return typeof root === 'string' ? [{ root, files: recordedFiles(data) }] : [];
      });
  } catch {
    return []; // an older database lists no frames
  }
};

/** The origin tables, the project folders and the frames of the studio's database `file`. */
export const readOrigins = async (file: string): Promise<Origins> => {
  const db = await openDatabase(file);
  if (db === undefined) {
    return {
      lora: new Set(),
      llm: new Set(),
      helper: new Set(),
      model: new Set(),
      projectRoots: [],
      frames: [],
      known: false,
    };
  }
  try {
    return {
      projectRoots: column(db, 'SELECT output_root FROM projects', 'output_root'),
      frames: frameRecords(db),
      lora: new Set(column(db, 'SELECT sha256 FROM lora_origins', 'sha256')),
      llm: new Set(column(db, 'SELECT sha256 FROM llm_origins', 'sha256')),
      // a file the user placed himself (source `local`) is his, whatever table it is listed in
      helper: new Set(
        column(db, "SELECT sha256 FROM helper_origins WHERE source <> 'local'", 'sha256'),
      ),
      model: new Set(
        column(db, "SELECT sha256 || '/' || path AS entry FROM model_origins", 'entry').map(
          (entry) => entry.slice(0, 64) + entry.slice(64).toLowerCase(),
        ),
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
