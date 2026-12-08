import { stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import {
  anonymousWorkspaceIds,
  folderKey,
  HELPER_KIND_TABLE,
  isInsideFolder,
  TRASH_FOLDER,
} from '@onart/core';

import { isOurLlamaBuild, isWorkFolder, LLAMA_FOLDER, wheelsFolderOf } from '@onart/infra';

import {
  engineHomeOf,
  enginesRootOf,
  installedEngine,
  isComfyHomeName,
  otherLayoutRoot,
} from './engine-home.ts';
import {
  catalogRoots,
  downloadRoot,
  loraFolders,
  modelRoots,
  onGuardedDrive,
} from './model-roots.ts';
import { sharedEngineHomes, subfolders } from './shared-engines.ts';
import { galleryFolder, galleryTrashFolder } from './trash.ts';

import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { Stores } from './stores.ts';
import type { EngineBuild, ModelRoot, PlaceSpec } from '@onart/core';
import type { StorageKind, StorageOwner } from '@onart/contracts';

/** What the places are built from: the config in force, the layout and the stores of projects. */
export interface PlaceSources {
  readonly config: () => StudioConfig;
  readonly layout: RuntimeLayout;
  readonly stores: Pick<Stores, 'projects' | 'workspaces' | 'projectActivity'>;
  /** Whether an install, update or sync of an engine runs now: every build but the one in force is then being made. */
  readonly engineBusy?: (() => boolean) | undefined;
}

/**
 * The folders of the data folder that are caches, logs and backups: each bounded already by the thing that writes it (the preview
 * and hub caches, the log files' rotation, the database backups' count), so the section shows them and never grows them.
 */
const CACHE_FOLDERS = ['cache', 'logs', 'backups'] as const;

/** The folders of a model root the helper models live in (`upscale_models`, `background_removal`, `vae_approx`). */
const HELPER_FOLDERS: ReadonlySet<string> = new Set(
  Object.values(HELPER_KIND_TABLE).map((spec) => spec.folder.toLowerCase()),
);

/** Which kind of model a folder of a model root holds: the catalogs' own folders by name, every other is image models. */
const kindOfFolder = (name: string): StorageKind => {
  const lower = name.toLowerCase();
  if (lower === 'loras') {
    return 'lora';
  }
  if (lower === 'llm') {
    return 'llm';
  }
  return HELPER_FOLDERS.has(lower) ? 'helper' : 'diffusion';
};

/** Whether `path` lies in a root the studio only reads (a model root marked read-only) or on the drive nothing of ours goes on. */
const readOnlyAt = (config: StudioConfig): ((path: string) => boolean) => {
  const roots = catalogRoots(config).filter((root) => root.readOnly);
  return (path) =>
    onGuardedDrive(path, config.guardedDrive) ||
    roots.some(
      (root) => folderKey(path) === folderKey(root.path) || isInsideFolder(path, root.path),
    );
};

/** Whose a model root is: the studio's download root its own, a read-only one (the guarded drive) the user's. */
const ownerOfRoot = (config: StudioConfig, root: ModelRoot): StorageOwner => {
  const own = downloadRoot(config);
  return own !== undefined && folderKey(own.path) === folderKey(root.path) ? 'studio' : 'user';
};

/** The folders of the model roots, one place each, by the kind of model they hold; the LoRA drop folder when it lies outside every root. */
const modelPlaces = async (config: StudioConfig): Promise<PlaceSpec[]> => {
  const roots = catalogRoots(config);
  const places = await Promise.all(
    roots.map(async (root): Promise<PlaceSpec[]> => {
      const owner = ownerOfRoot(config, root);
      return (await subfolders(root.path)).map((name) => ({
        kind: kindOfFolder(name),
        label: name,
        group: root.path,
        path: join(root.path, name),
        readOnly: root.readOnly,
        owner,
      }));
    }),
  );
  const drop = loraFolders(config).slice(modelRoots(config).length);
  return [
    ...places.flat(),
    ...drop.map((path) => ({
      kind: 'lora' as const,
      label: basename(path),
      path,
      readOnly: false,
      owner: 'user' as const,
    })),
  ];
};

/**
 * Whether the folder is an engine build the studio made: ComfyUI's by its install record, or by its work mark when the build was
 * stopped before the record (a work folder: `free` while no install runs, `updating` while one does), llama.cpp's by its marker.
 */
const madeByStudio = async (path: string, family: 'comfy' | 'llama'): Promise<boolean> => {
  try {
    return family === 'llama'
      ? await isOurLlamaBuild(path)
      : (await installedEngine(path)) !== undefined || (await isWorkFolder(path));
  } catch {
    return false; // a record that cannot be read proves nothing: the folder is not offered for removal
  }
};

/**
 * What an engine folder is: in force (ComfyUI's home, llama.cpp's `llama`), being made (a `.part` folder, or any build while an
 * install, update or sync runs), an old build the studio made, or a folder it did not make. A build another copy of Onart that
 * shares the engines' root names in its config (`named`) is in use too: neither the sweep nor the removal after a switch takes it.
 */
const buildOf = async (
  path: string,
  home: string,
  busy: boolean,
  named: ReadonlySet<string>,
): Promise<EngineBuild> => {
  const name = basename(path).toLowerCase();
  const family = isComfyHomeName(name) || folderKey(path) === folderKey(home) ? 'comfy' : 'llama';
  if (
    folderKey(path) === folderKey(home) ||
    named.has(folderKey(path)) ||
    (family === 'llama' && name === LLAMA_FOLDER)
  ) {
    return { state: 'in-use' };
  }
  if (name.endsWith('.part') || busy) {
    return { state: 'updating' };
  }
  return { state: (await madeByStudio(path, family)) ? 'free' : 'foreign' };
};

/** The engine builds of a root by their names: ComfyUI's homes and llama.cpp's folders (only its old builds when `oldOnly`). */
const buildsIn = async (root: string, oldOnly: boolean): Promise<string[]> =>
  (await subfolders(root))
    .filter(
      (name) => isComfyHomeName(name) || (oldOnly ? /^llama-b\d+$/i : /^llama(-.+)?$/i).test(name),
    )
    .map((name) => join(root, name));

/**
 * ComfyUI's homes (the one in force and the builds beside it) and llama.cpp's builds, in the engines' root, each with what it is;
 * with the builds the studio made at the other end of an Onart folder's layouts ({@link otherLayoutRoot}): the home it left when
 * its builds moved into `engines` goes once the new one is ready, and an older copy left there is offered. A folder there the
 * studio did not make is not listed at all.
 */
const enginePlaces = async (
  config: StudioConfig,
  layout: RuntimeLayout,
  busy: boolean,
): Promise<PlaceSpec[]> => {
  const root = enginesRootOf(config, layout);
  const home = engineHomeOf(config, layout);
  const named = new Set((await sharedEngineHomes(config, layout)).map(folderKey));
  const other = otherLayoutRoot(root);
  const seen = new Set<string>();
  const placeOf = async (path: string): Promise<PlaceSpec> => ({
    kind: 'engine' as const,
    label: basename(path),
    path,
    readOnly: false,
    owner: 'studio' as const,
    build: await buildOf(path, home, busy, named),
  });
  const first = (path: string): boolean =>
    !seen.has(folderKey(path)) && seen.add(folderKey(path)).size > 0;
  const own = await Promise.all(
    [home, ...(await buildsIn(root, false))].filter(first).map(placeOf),
  );
  const older = other === undefined ? [] : (await buildsIn(other, true)).filter(first);
  const made = (await Promise.all(older.map(placeOf))).filter(
    (place) => place.build?.state !== 'foreign',
  );
  return [...own, ...made];
};

/** The live projects outside the anonymous session: the folder each keeps its frames in, with how many frames it holds. */
const projectPlaces = (
  config: StudioConfig,
  stores: PlaceSources['stores'],
  readOnly: (path: string) => boolean,
): PlaceSpec[] => {
  const workspaces = stores.workspaces.list();
  const anonymous = anonymousWorkspaceIds(workspaces);
  const names = new Map(workspaces.map((workspace) => [workspace.id, workspace.name]));
  const seen = stores.projectActivity.read();
  const gallery = galleryFolder(config);
  return stores.projects
    .list()
    .filter((project) => !anonymous.has(project.workspaceId))
    .map((project) => ({
      kind: 'project' as const,
      label: project.name,
      group: names.get(project.workspaceId),
      path: project.outputRoot.win,
      readOnly: readOnly(project.outputRoot.win),
      owner: isInsideFolder(project.outputRoot.win, gallery)
        ? ('studio' as const)
        : ('user' as const),
      items: seen.get(project.id)?.frames ?? 0,
      workspaceId: project.workspaceId,
      projectId: project.id,
    }));
};

/** The gallery's shared trash, and the `_trash` a project still keeps of its own when it has one (a folder an older studio left). */
const trashPlaces = async (
  config: StudioConfig,
  projects: readonly PlaceSpec[],
  readOnly: (path: string) => boolean,
): Promise<PlaceSpec[]> => {
  const shared = galleryTrashFolder(config);
  const own = await Promise.all(
    projects
      .filter((project) => folderKey(join(project.path, TRASH_FOLDER)) !== folderKey(shared))
      .map(async (project) => {
        const path = join(project.path, TRASH_FOLDER);
        const there = await stat(path).then(
          (info) => info.isDirectory(),
          () => false, // no folder of its own: nothing to show
        );
        return there
          ? [
              {
                ...project,
                kind: 'trash' as const,
                path,
                items: undefined,
                readOnly: readOnly(path),
              },
            ]
          : [];
      }),
  );
  return [
    {
      kind: 'trash',
      label: TRASH_FOLDER,
      group: galleryFolder(config),
      path: shared,
      readOnly: readOnly(shared),
      owner: 'studio',
    },
    ...own.flat(),
  ];
};

/** The studio's caches, logs and backups in its data folder. */
const cachePlaces = (config: StudioConfig): PlaceSpec[] =>
  CACHE_FOLDERS.map((name) => ({
    kind: 'cache',
    label: name,
    group: config.dataDir,
    path: join(config.dataDir, name),
    readOnly: false,
    owner: 'studio',
  }));

/**
 * The wheels a stopped engine install keeps in the home in force, so its retry fetches only what is missing: a cache of the studio's
 * own that goes by a delete, and by itself once no install has used it for a set time. It is held while an install, update or sync runs.
 */
const wheelsPlace = (config: StudioConfig, layout: RuntimeLayout, busy: boolean): PlaceSpec => {
  const home = engineHomeOf(config, layout);
  return {
    kind: 'cache',
    label: 'wheels',
    group: home,
    path: wheelsFolderOf(home),
    readOnly: false,
    owner: 'studio',
    build: { state: busy ? 'updating' : 'free' },
  };
};

/**
 * Every place the studio keeps or reads, from the settings, the layout and the stores at the call (never a literal path): the model
 * roots' folders by kind, the engines, the projects, the caches and the trashes. A folder in a read-only root says so; the walk only reads.
 */
export const listPlaces = async ({
  config,
  layout,
  stores,
  engineBusy,
}: PlaceSources): Promise<PlaceSpec[]> => {
  const now = config();
  const readOnly = readOnlyAt(now);
  const projects = projectPlaces(now, stores, readOnly);
  const [models, engines, trash] = await Promise.all([
    modelPlaces(now),
    enginePlaces(now, layout, engineBusy?.() ?? false),
    trashPlaces(now, projects, readOnly),
  ]);
  return [
    ...models,
    ...engines,
    ...projects,
    ...cachePlaces(now),
    wheelsPlace(now, layout, engineBusy?.() ?? false),
    ...trash,
  ];
};
