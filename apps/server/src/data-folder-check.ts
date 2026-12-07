/**
 * `settings.dataFolderCheck`: judges a folder as the app's data folder without touching
 * it. The shell's pointer file decides which folder the studio starts with, so the path the user
 * names here is only a pointer; the server keeps judging paths with its own policy and the
 * shell asks again right before it writes the pointer. The order of the tests is the order of the
 * refusals the user meets: where it is (drive, system drive), what it collides with (the folder in
 * force, the model / engine / gallery folders, a studio that has it open), whether it can be
 * written, and last what it holds. The look into an Onart folder is read-only. The one write is the
 * writability probe: it creates and deletes `.onart-write-test-<pid>` in the folder, or in its nearest
 * existing parent when the folder is missing, and leaves nothing behind.
 */
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, win32 } from 'node:path';

import { FolderPathSchema, PRODUCT_NAME } from '@onart/contracts';
import { inspectStudioDatabase } from '@onart/infra';

import { isProcessAlive } from './launcher/process-alive.ts';
import { pidFileStore } from './launcher/pid-file.ts';
import { modelFolders } from './output-root.ts';
import { within } from './paths-policy.ts';
import { dataDirInRoot, installFolderOf } from './runtime-layout.ts';

import type { StudioConfig } from './config.ts';
import type { ForbiddenPath } from './output-root.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type {
  DataFolderCheckInput,
  DataFolderRefusalReason,
  DataFolderVerdict,
  PathRefusalWhat,
} from '@onart/contracts';
import type { DatabaseInspection } from '@onart/infra';

/** The studio's database, the one file that makes a folder an Onart data folder. */
const DATABASE_FILE = 'studio.db';

/** What the judge reads of the running studio, and the machine facts a test replaces. */
export interface DataFolderCheckDeps {
  /** The config in force: `dataDir`, the model folders, `paths.gallery`. Read at each call. */
  readonly config: () => StudioConfig;
  /** The engine home in force (`pathsInForce.engine`): it follows `paths.engine` at once; it answers the engines' root when the home lies in one. */
  readonly engineHome: () => string;
  readonly layout: RuntimeLayout;
  /** Whether the anonymous session lives: the data folder stays until it ends, so its purge finds what it made. */
  readonly sessionLive: () => boolean;
  /** The drive nothing of ours goes on; the config's `guardedDrive` unless a test names another. */
  readonly systemDrive?: string;
  /** Whether the drive `X:` exists on this PC; the real check unless a test replaces it. */
  readonly driveExists?: (drive: string) => boolean;
  /** Whether a process lives; the real check unless a test replaces it. */
  readonly isAlive?: (pid: number) => boolean;
  /** Looks into a `studio.db`; the real read-only look unless a test replaces it. */
  readonly inspect?: (file: string) => DatabaseInspection;
}

/**
 * A folder judged: the verdict the API answers. `fromUser` says the caller is one of the user's clients: only they hear the
 * refusal of a live anonymous session (an agent would learn from it that the session lives; the switch itself goes through
 * the shell, a user's client).
 */
export type DataFolderCheck = (
  input: DataFolderCheckInput,
  fromUser: boolean,
) => Promise<DataFolderVerdict>;

const refused = (
  path: string,
  reason: DataFolderRefusalReason,
  message: string,
  what?: PathRefusalWhat,
): DataFolderVerdict => ({
  ok: false,
  kind: 'refused',
  path,
  reason,
  message,
  ...(what === undefined ? {} : { what }),
});

/**
 * `input` as a canonical drive path (`E:\Art`), or a refusal. A relative path, a network or WSL
 * path, `E:` alone and a path with a `.` / `..` segment or a character Windows forbids are all
 * `not-local`: the app's data lives on a drive of this PC.
 */
const canonical = (raw: string): string | DataFolderVerdict => {
  const parsed = /^[A-Za-z]:[\\/]/.test(raw) ? FolderPathSchema.safeParse(raw) : undefined;
  return parsed?.success === true
    ? parsed.data
    : refused(
        raw,
        'not-local',
        `${raw} is not a path on a drive of this PC: use a path like E:\\${PRODUCT_NAME}`,
      );
};

/** Whether `path` is a whole drive (`E:\`). */
const isDriveRoot = (path: string): boolean => {
  const bare = (text: string): string => text.replace(/[\\/]+$/, '');
  return bare(win32.parse(path).root) === bare(path);
};

/** The folder judged for what was typed: `typed` itself, or for a root its data folder `<root>\data`, which the verdict names and the shell is asked for; or a refusal. */
const folderJudged = (typed: string, root: boolean): string | DataFolderVerdict => {
  const named = canonical(typed);
  if (typeof named !== 'string' || !root) return named;
  // a whole drive is no root: its `data` would read back as a data folder of no root
  return isDriveRoot(named)
    ? refused(named, 'drive-root', `${named} is a whole drive; pick a folder on it`)
    : dataDirInRoot(named);
};

/**
 * Whether anything can be created at `path`: its nearest existing folder takes a file. Writes and
 * deletes a `.onart-write-test-<pid>` probe there.
 */
const isWritable = (path: string): boolean => {
  // A file is not a folder at all: the contents test says so.
  if (existsSync(path) && !statSync(path).isDirectory()) return true;
  let folder = path;
  while (!existsSync(folder)) {
    const parent = dirname(folder);
    if (parent === folder) return false;
    folder = parent;
  }
  const probe = join(folder, `.onart-write-test-${String(process.pid)}`);
  try {
    writeFileSync(probe, '');
    rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
};

/**
 * The folders the data folder may not lie in nor hold: models, engine, gallery, the data in force, the program files; for a
 * root, the whole install folder (a data folder there, an earlier build's `<install>\data`, stays allowed).
 */
const guardedFolders = (
  config: StudioConfig,
  layout: RuntimeLayout,
  engineHome: string,
  root: boolean,
): ForbiddenPath[] => [
  ...modelFolders(config),
  {
    path: layout.enginesDir(config.dataDir, config.paths.engine),
    what: "the engine's folder",
    kind: 'engine',
  },
  { path: engineHome, what: "the engine's folder", kind: 'engine' },
  ...(config.paths.gallery === undefined
    ? []
    : [{ path: config.paths.gallery, what: 'the gallery folder', kind: 'gallery' as const }]),
  { path: config.dataDir, what: 'the data folder in force', kind: 'data' },
  // The install folder: an uninstall removes the program files, so no data may live among them.
  ...(layout.mode === 'packaged'
    ? [
        {
          path: root ? installFolderOf(layout) : layout.root,
          what: 'the installed program files',
          kind: 'program' as const,
        },
      ]
    : []),
];

/** What the folder holds, or the refusal. */
const contentsOf = (
  path: string,
  inspect: (file: string) => DatabaseInspection,
): DataFolderVerdict => {
  if (!existsSync(path)) return { ok: true, path, kind: 'empty' };
  if (!statSync(path).isDirectory()) {
    return refused(path, 'foreign', `${path} is a file, not a folder`);
  }
  const names = readdirSync(path);
  if (names.length === 0) return { ok: true, path, kind: 'empty' };
  if (!names.some((name) => name.toLowerCase() === DATABASE_FILE)) {
    return refused(
      path,
      'foreign',
      `${path} is not empty and holds no ${PRODUCT_NAME} data (no ${DATABASE_FILE}); pick an empty folder`,
    );
  }
  const found = inspect(join(path, DATABASE_FILE));
  if (found.kind === 'newer') {
    return refused(
      path,
      'database-newer',
      `The database in ${path} was written by a newer ${PRODUCT_NAME} than this one`,
    );
  }
  if (found.kind === 'unreadable') {
    return refused(path, 'unreadable', `The database in ${path} cannot be read: ${found.message}`);
  }
  return { ok: true, path, kind: 'onart', projects: found.projects, frames: found.frames };
};

/** A refusal for the first of `guarded` that `path` lies in or holds, or undefined. */
const collision = (
  path: string,
  guarded: readonly ForbiddenPath[],
): DataFolderVerdict | undefined => {
  const inside = guarded.find((one) => within(path, one.path));
  if (inside !== undefined) {
    return refused(
      path,
      'inside',
      `${path} lies in ${inside.what} (${inside.path}); the app's data must not go there`,
      inside.kind,
    );
  }
  const held = guarded.find((one) => within(one.path, path));
  return held === undefined
    ? undefined
    : refused(
        path,
        'holds',
        `${path} would hold ${held.what} (${held.path}); pick a folder beside it, not above it`,
        held.kind,
      );
};

/** A refusal when `path` is the data folder in force, on the guarded drive (none for an installed app) or a whole drive, or undefined. */
const whereRefusal = (
  path: string,
  dataDir: string,
  guarded: string | undefined,
): DataFolderVerdict | undefined => {
  if (within(path, dataDir) && within(dataDir, path)) {
    return refused(path, 'same', `${path} is the data folder in use now`);
  }
  if (guarded !== undefined && within(path, guarded)) {
    return refused(
      path,
      'system-drive',
      `${path} is on drive ${guarded.toUpperCase()}, where nothing of the studio goes`,
    );
  }
  return isDriveRoot(path)
    ? refused(path, 'drive-root', `${path} is a whole drive; pick a folder on it`)
    : undefined;
};

/**
 * Builds the judge behind `settings.dataFolderCheck`: a live anonymous session (the user's clients only) → drive → system drive → the folder in force →
 * what it lies in or holds → a studio with it open → writable → what it contains.
 */
export const makeDataFolderCheck = (deps: DataFolderCheckDeps): DataFolderCheck => {
  const {
    layout,
    driveExists = (drive: string) => existsSync(`${drive}\\`),
    isAlive = isProcessAlive,
    inspect = (file: string) => inspectStudioDatabase(file, layout.migrationsDir),
  } = deps;
  return async ({ path: typed, root = false }, fromUser) => {
    const path = folderJudged(typed.trim(), root);
    if (typeof path !== 'string') return path;
    if (fromUser && deps.sessionLive()) {
      return refused(
        path,
        'anonymous',
        'An anonymous session is live: end it before switching the data folder',
      );
    }
    const config = deps.config();
    const drive = win32.parse(path).root.slice(0, 2);
    if (!driveExists(drive)) {
      return refused(
        path,
        'no-drive',
        `${path} is on drive ${drive.toUpperCase()}, which this PC does not have`,
      );
    }
    const where = whereRefusal(path, config.dataDir, deps.systemDrive ?? config.guardedDrive);
    if (where !== undefined) return where;
    const guarded = collision(path, guardedFolders(config, layout, deps.engineHome(), root));
    if (guarded !== undefined) return guarded;
    const live = await pidFileStore(path).read();
    if (live !== undefined && isAlive(live.pid)) {
      return refused(
        path,
        'in-use',
        `A ${PRODUCT_NAME} studio (process ${String(live.pid)}) has ${path} open`,
      );
    }
    if (!isWritable(path)) return refused(path, 'not-writable', `The app cannot write to ${path}`);
    return contentsOf(path, inspect);
  };
};
