import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { makeOutputRootJudge } from '@onart/core';

import { isEnginesFolder, rootOfHome } from './engine-home.ts';
import { comfyDesktopFolders } from './model-roots.ts';
import { buildOutputRootJudge, modelFolders, SERVICE_DIRS, withTarget } from './output-root.ts';

import type { PathsConfig, StudioConfig } from './config.ts';
import type { ForbiddenPath } from './output-root.ts';
import type { FolderRefusal } from '@onart/core';
import type { RuntimeLayout } from './runtime-layout.ts';

/** The three keys of the `paths` section. */
export type PathKey = keyof PathsConfig;

/** Why a folder is refused: the key it was typed into, one English line and the typed reason. */
export interface PathRefusal extends FolderRefusal {
  readonly key: PathKey;
}

/** What `checkPaths` judges. */
export interface PathsCheck {
  /** The config in force: `dataDir`, the model roots; its `paths` are replaced by `candidate`. */
  readonly config: StudioConfig;
  readonly layout: RuntimeLayout;
  /** The `paths` section as it would be after the change. */
  readonly candidate: PathsConfig;
  /** The engine home in force: it follows `paths.engine` at once (the live config's), never the home the studio started with. */
  readonly engineHome: string;
  /** The keys the change names with a folder (a key being forgotten is not judged). */
  readonly keys: readonly PathKey[];
}

/** What each key is called in a refusal, and what ends it. */
const KEYS: Readonly<Record<PathKey, { subject: string; tail: string }>> = {
  engine: { subject: 'the engine folder', tail: 'the engine cannot be installed there' },
  models: { subject: 'the models folder', tail: 'model files must not go there' },
  gallery: { subject: 'the gallery folder', tail: 'frames must not go there' },
};

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const DRIVE_ROOT = /^([A-Za-z]:)\\/;

/** Whether `path` is a whole drive (`E:` or `E:\`). */
export const isDriveRoot = (path: string): boolean => /^[A-Za-z]:\\?$/.test(path);

/** A refusal for a folder that is not on a drive of this PC; undefined when it is. */
export const driveRefusal = (path: string, subject: string): FolderRefusal | undefined => {
  const drive = DRIVE_ROOT.exec(path)?.[1];
  if (drive === undefined) {
    return {
      message: `${capital(subject)} ${path} is not on a drive of this PC: use a path like E:\\Folder`,
      reason: 'not-local',
    };
  }
  return existsSync(`${drive}\\`)
    ? undefined
    : {
        message: `${capital(subject)} ${path} is on drive ${drive.toUpperCase()}, which this PC does not have`,
        reason: 'no-drive',
      };
};

/**
 * A refusal for a path that names a file, or whose nearest existing parent is a file (nothing can be made below a file); undefined
 * for a folder and for a folder that does not exist yet (made on demand).
 */
export const notAFolderRefusal = (path: string, subject: string): FolderRefusal | undefined => {
  let nearest = path;
  while (!existsSync(nearest)) {
    const parent = dirname(nearest);
    if (parent === nearest) {
      return undefined;
    }
    nearest = parent;
  }
  return statSync(nearest).isDirectory()
    ? undefined
    : {
        message: `${capital(subject)} ${path} is, or lies below, a file: it must be a folder`,
        reason: 'not-a-folder',
      };
};

const SERVICE_FOLDERS = (dataDir: string): ForbiddenPath[] =>
  SERVICE_DIRS.map((name) => ({
    path: join(dataDir, name),
    what: 'a studio service folder',
    kind: 'service' as const,
  }));

const engineFolder = (path: string): ForbiddenPath => ({
  path,
  what: "the engine's folder",
  kind: 'engine',
});

/** The folders a key's folder may not lie in, beyond the system drive. */
const forbiddenFor = (
  key: Exclude<PathKey, 'gallery'>,
  { config, layout, candidate, engineHome }: PathsCheck,
): ForbiddenPath[] => {
  const withCandidate: StudioConfig = { ...config, paths: candidate };
  const service = SERVICE_FOLDERS(config.dataDir);
  const homes = [engineHome, ...(candidate.engine === undefined ? [] : [candidate.engine])];
  // the engines' root is weighed as the engine's folder: nothing the studio keeps elsewhere may lie in it
  const engines = homes
    .flatMap((home) => [home, rootOfHome(home)])
    .flatMap((path) => (path === undefined ? [] : [engineFolder(path)]));
  const gallery: ForbiddenPath[] =
    candidate.gallery === undefined
      ? []
      : [{ path: candidate.gallery, what: 'the gallery folder', kind: 'gallery' }];
  if (key === 'engine') {
    return [...modelFolders(withCandidate), ...gallery, ...service];
  }
  const enginesDir = engineFolder(layout.enginesDir(config.dataDir));
  // The models folder may be any model folder but Comfy Desktop's, which the studio never writes.
  return [
    ...comfyDesktopFolders()
      .flatMap(withTarget)
      .map((path) => ({
        path,
        what: "Comfy Desktop's model folder",
        kind: 'desktop-models' as const,
      })),
    enginesDir,
    ...engines,
    ...gallery,
    ...service,
  ];
};

const normal = (path: string): string =>
  path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();

/** Whether `path` is `folder` or lies in it (Windows: case-insensitive). */
export const within = (path: string, folder: string): boolean => {
  const [inner, outer] = [normal(path), normal(folder)];
  return inner === outer || inner.startsWith(`${outer}\\`);
};

/** Folders that must not lie inside the engine or models folder (they would be written into). */
const heldBy = (
  key: Exclude<PathKey, 'gallery'>,
  { config, layout, candidate, engineHome }: PathsCheck,
): ForbiddenPath[] => {
  const { engine, gallery } = candidate;
  const rest: PathsConfig = {
    ...(engine === undefined ? {} : { engine }),
    ...(gallery === undefined ? {} : { gallery }),
  };
  // the candidate models folder is not "another" model folder, nor is the app's own default one
  // (it stops being a root once the candidate is set)
  const others: StudioConfig =
    key === 'models'
      ? { ...config, paths: rest, modelsHome: undefined }
      : { ...config, paths: candidate };
  const held: ForbiddenPath[] = [
    { path: config.dataDir, what: "the studio's data folder", kind: 'data' },
    ...modelFolders(others),
    ...(candidate.gallery === undefined
      ? []
      : [{ path: candidate.gallery, what: 'the gallery folder', kind: 'gallery' as const }]),
  ];
  held.push(engineFolder(engineHome));
  if (key === 'models') {
    held.push(engineFolder(layout.enginesDir(config.dataDir)));
    if (candidate.engine !== undefined) {
      held.push(engineFolder(candidate.engine));
    }
  }
  return held;
};

/** The English line of a refused engine or models folder: what it lies in or holds, and where that is. */
const refusalLine = (
  key: Exclude<PathKey, 'gallery'>,
  path: string,
  what: string,
  where: string,
) => {
  const { subject, tail } = KEYS[key];
  return `${capital(subject)} ${path} ${what} (${where}); ${tail}`;
};

/** The engine folder's own refusals: a whole drive (it or its engines root), or the inside of the home in use. */
const engineRefusal = (
  path: string,
  root: string | undefined,
  home: string,
): FolderRefusal | undefined => {
  const { subject, tail } = KEYS.engine;
  if (isDriveRoot(path) || (root !== undefined && isDriveRoot(root))) {
    return {
      message: `${capital(subject)} ${path} is a whole drive; ${tail}`,
      reason: 'drive-root',
    };
  }
  // a build in an `engines` folder used as the home itself (an older layout) is the place every new build goes, not the inside of it
  const buildInHome = root !== undefined && normal(root) === normal(home) && isEnginesFolder(home);
  return within(path, home) && normal(path) !== normal(home) && !buildInHome
    ? {
        message: refusalLine('engine', path, "lies in the engine's folder in use", home),
        reason: 'inside',
        what: 'engine',
        at: home,
      }
    : undefined;
};

/**
 * The reverse check of `forbiddenFor`: the engine or models folder may not hold a
 * folder the studio keeps elsewhere, nor (engine) a bare drive root or the inside of the home in use.
 */
const holdsRefusal = (key: PathKey, path: string, check: PathsCheck): FolderRefusal | undefined => {
  if (key === 'gallery') {
    return undefined;
  }
  // a home of our name lies in an engines root, which the studio weighs and opens as the engine's folder: it is held to the same rules
  const root = key === 'engine' ? rootOfHome(path) : undefined;
  const scope = root ?? path;
  const own = key === 'engine' ? engineRefusal(path, root, check.engineHome) : undefined;
  if (own !== undefined) {
    return own;
  }
  const held = heldBy(key, check).find(
    (one) =>
      within(one.path, scope) &&
      // the engine folder may be the home in use itself, and an engines root holds engines
      !(
        key === 'engine' &&
        (root === undefined
          ? normal(one.path) === normal(check.engineHome) && normal(path) === normal(one.path)
          : one.kind === 'engine')
      ),
  );
  return held === undefined
    ? undefined
    : {
        message: refusalLine(key, path, `holds ${held.what}`, held.path),
        reason: 'holds',
        what: held.kind,
        at: held.path,
      };
};

/** Why one folder is refused for `key`, or undefined when it is fine. */
const judge = (key: PathKey, path: string, check: PathsCheck): FolderRefusal | undefined => {
  const { config, layout, candidate } = check;
  const { subject, tail } = KEYS[key];
  const refusal = driveRefusal(path, subject);
  if (refusal !== undefined) {
    return refusal;
  }
  if (key === 'gallery') {
    return buildOutputRootJudge({ ...config, paths: candidate }, layout, {
      subject,
      also: [engineFolder(rootOfHome(check.engineHome) ?? check.engineHome)],
    })(path);
  }
  return (
    makeOutputRootJudge({
      drives: config.guardedDrive === undefined ? [] : [config.guardedDrive],
      folders: forbiddenFor(key, check),
      subject,
      tail,
    })(path) ?? holdsRefusal(key, path, check)
  );
};

/**
 * Judges the folders a `settings.set` names: each must be on a drive this PC
 * has, not on the guarded drive (`config.guardedDrive`), and not lie where the studio must not put its files — the
 * engine home or `engines\`, a model folder, Comfy Desktop's (never written), the gallery, a
 * studio service folder — in the words of the output-root policy. The gallery is judged by that
 * very policy, so a folder is good for a new project exactly when `projects.add` would take it.
 * Returns the first refusal with its typed reason, or undefined when every named folder is fine.
 */
export const checkPaths = (check: PathsCheck): PathRefusal | undefined => {
  for (const key of check.keys) {
    const path = check.candidate[key];
    const refusal = path === undefined ? undefined : judge(key, path, check);
    if (refusal !== undefined) {
      return { key, ...refusal };
    }
  }
  return undefined;
};
