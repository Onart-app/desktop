import { basename, join, resolve } from 'node:path';

import { placeInRoot, rootOfFolders, sameFolder } from '@onart/contracts';
import { makeMoveFolder } from '@onart/core';
import {
  clearEngineHome,
  ENGINES_ROOT_RECORD_FILE,
  engineFolderLimits,
  holdsEngineRecord,
  installEngine,
  LLAMA_FOLDER,
  makeFolderDisk,
  makeFolderFit,
  makeFolderMeter,
  makeGalleryFiles,
  makeMoveJournal,
  MODELS_ROOT_RECORD_FILE,
  OWNED_FOLDER_FILE,
  systemClock,
} from '@onart/infra';

import { engineHomeOf, enginesRootAt, sharedRootOf } from './engine-home.ts';
import { buildOfRun, installOptions, workReason } from './environment.ts';
import { buildGalleryMove, queueFor } from './gallery-move.ts';
import { comfyDesktopFolders } from './model-roots.ts';
import { checkPaths, within } from './paths-policy.ts';
import { otherCopyIn, unlistLeftRoots } from './shared-engines.ts';

import type { StudioConfig } from './config.ts';
import type { EngineSetup } from './engines.ts';
import type { EnvironmentContext } from './environment.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { SettingsStore } from './settings.ts';
import type { Stores } from './stores.ts';
import type { ActiveDownload } from '@onart/contracts';
import type { StudioDatabase } from '@onart/infra';
import type {
  EventBus,
  FolderDisk,
  FolderKindRow,
  FolderMeter,
  FolderRootRow,
  GalleryFiles,
  MoveFolder,
  MoveGallery,
  MoveJournal,
  Scheduler,
} from '@onart/core';
import type { Logger } from 'pino';

/** What the folder moves are built from. */
export interface FolderMoveContext {
  /** The config as the studio started (`dataDir`, the engine home in use). */
  config: StudioConfig;
  layout: RuntimeLayout;
  /** The live settings: the folders in force, the judge's input, and the write that switches a folder. */
  settings: SettingsStore;
  stores: Stores;
  setup: EngineSetup;
  scheduler: Scheduler;
  bus: EventBus;
  log: Logger;
  /** The gallery's own move, the first row of the table. */
  galleryMove: MoveGallery;
  /** The downloads of every catalog that run now: a models folder does not move under one. */
  downloads: () => ActiveDownload[];
  /** What the engine's rebuild at the new folder is built from (the installer, with its fakes in a test). */
  environment: EnvironmentContext;
  /** The file side; infra's real one unless a test brings its own. */
  files?: GalleryFiles | undefined;
  /** The deletes of a clear and the record of the move in flight: one pair for the gallery's move and these. */
  disk: FolderDisk;
  journal: MoveJournal;
  /** Weighs the old engine folder for the ask's estimate; the real walk unless a test brings its own. */
  meter?: FolderMeter | undefined;
}

/**
 * Builds the engine at `to` for a move of its folder: the installer's own steps on the new home (the venv made there by uv from the
 * package cache, never copied, for its paths are absolute), on the torch build the old home was installed with. The home in use is
 * not touched, and the engine slot is not suspended: nothing runs from `to` until the folder in force switches.
 */
const rebuildEngineAt = async (
  context: EnvironmentContext,
  from: string,
  to: string,
  signal: AbortSignal,
): Promise<void> => {
  const build = await buildOfRun(resolve(from), context.hardware);
  await installEngine({ ...installOptions(context), home: resolve(to), build, signal });
};

/**
 * The resources the old engine home is cleared against. In the repo the default home is the main tree's own `engines\comfy`, a
 * checkout of the resources even when this studio runs from a worktree (whose resources are another folder): it keeps its tracked
 * files. Any other home is a copy, cleared of the files the install copied from the resources.
 */
export const clearedAgainst = (layout: RuntimeLayout, dataDir: string, home: string): string =>
  layout.mode === 'dev' && sameFolder(resolve(home), resolve(layout.engineHome(dataDir)))
    ? resolve(home)
    : resolve(layout.engineResources);

/** The file where the move in flight is kept: under `data\run`, with the other records of the studio's processes. */
const journalFile = (dataDir: string): string => join(dataDir, 'run', 'folder-move.json');

/** The judge of a new folder for `key`, the very check `settings.set` applies to `paths.<key>`. */
const judgeOf = (context: FolderMoveContext, key: 'models' | 'engine') => (folder: string) => {
  const now = context.settings.config();
  return checkPaths({
    config: now,
    layout: context.layout,
    candidate: { ...now.paths, [key]: folder },
    keys: [key],
    engineHome: engineHomeOf(now, context.layout),
  });
};

/**
 * The records of the copies of Onart that share a folder, and the mark of a folder Onart made: they lie in the folders a move
 * carries, and are none of its files.
 */
const RECORD_FILES = new Set(
  [ENGINES_ROOT_RECORD_FILE, MODELS_ROOT_RECORD_FILE, OWNED_FOLDER_FILE].map((name) =>
    name.toLowerCase(),
  ),
);

/**
 * The files of a folder move without those records and marks: never counted, copied or cleared, so a folder that holds only its
 * record has nothing to move, and a mark is never carried into a folder that was there (the new folder is marked when the move makes
 * it); the studio's own entry leaves the old record at the switch.
 */
const withoutRecords = (files: GalleryFiles): GalleryFiles => ({
  ...files,
  scan: async (root, signal) =>
    (await files.scan(root, signal)).filter(
      (entry) => !RECORD_FILES.has(basename(entry.path).toLowerCase()),
    ),
});
// `files.makeTarget` stays through the spread: a move into a folder that is not there makes and marks it

/**
 * Writes the new folders in force in one `settings.set`, then takes the studio out of the records of the folders it left (a
 * record that could not be changed is logged: it only spares more than it must).
 */
const switchPaths = async (
  context: FolderMoveContext,
  paths: { models?: string; engine?: string },
): Promise<void> => {
  const before = context.settings.config();
  await context.settings.set({ paths });
  await unlistLeftRoots(before, context.settings.config(), context.layout).catch(
    (error: unknown) => {
      context.log.warn({ err: error }, 'a folder the studio left could not unlist its config');
    },
  );
};

/** The row of the models folder: held with the queue and the engines stopped, switched by `paths.models`. */
const modelsRow = (context: FolderMoveContext): FolderKindRow => {
  const { settings, scheduler, setup, log } = context;
  const queue = queueFor(scheduler, context.stores.jobs);
  return {
    folder: () => settings.pathsInForce().models,
    judge: judgeOf(context, 'models'),
    // a folder of models that belongs to another program (Comfy Desktop's) is read, never moved
    notOwned: () => {
      const folder = settings.pathsInForce().models;
      return folder !== undefined && comfyDesktopFolders().some((other) => within(folder, other))
        ? "the models folder is another program's: it is never moved"
        : undefined;
    },
    busy: () =>
      workReason(setup, scheduler) ??
      (context.downloads().length > 0
        ? 'a model is being downloaded: wait for it to finish'
        : undefined),
    hold: async () => {
      const release = queue.pause();
      // the engine may hold files of the folder open: it stops (nothing starts it again until a job asks)
      await scheduler.stopEngines().catch((error: unknown) => {
        log.warn({ err: error }, 'stopping the engines before the models move failed');
      });
      return release;
    },
    // a folder another copy of Onart lists itself in: the clear would take the models that copy still reads
    sharedWith: (from) => otherCopyIn(from, MODELS_ROOT_RECORD_FILE, settings.config()),
    switchTo: (folder) => switchPaths(context, { models: folder }),
  };
};

/** Where llama.cpp stands when the engine's home is `home`: `llama` in the engines' root, as the helper's server finds it. */
const llamaFolderAt = (context: FolderMoveContext, home: string): string =>
  join(enginesRootAt(home, context.layout, context.config.dataDir), LLAMA_FOLDER);

/** The row of the engine folder: rebuilt at the target, switched by `paths.engine`, cleared by its record's list. */
const engineRow = (context: FolderMoveContext): FolderKindRow => {
  const { settings, scheduler, setup, layout } = context;
  const queue = queueFor(scheduler, context.stores.jobs);
  const meter = context.meter ?? makeFolderMeter();
  return {
    folder: () => engineHomeOf(settings.config(), layout),
    judge: judgeOf(context, 'engine'),
    busy: () => workReason(setup, scheduler),
    notOwned: () =>
      layout.ownsEngineHome
        ? undefined
        : "this studio runs from a checkout whose engine is another folder's: move the engine from the studio that owns it",
    hold: () => Promise.resolve(queue.pause()),
    // an engines' root another copy of Onart shares: llama.cpp and the builds it runs would move away under it
    sharedWith: async () => {
      const root = sharedRootOf(settings.config(), layout);
      return root === undefined
        ? undefined
        : otherCopyIn(root, ENGINES_ROOT_RECORD_FILE, settings.config());
    },
    switchTo: (folder) => switchPaths(context, { engine: folder }),
    engine: {
      // a record that cannot be read is no engine to carry
      holds: (from) => holdsEngineRecord(resolve(from)).catch(() => false),
      alongside: ({ from, to }) => {
        // llama.cpp follows the engines' root, which an engine home of our name defines; any other home leaves it where it is
        const old = llamaFolderAt(context, from);
        const next = llamaFolderAt(context, to);
        return sameFolder(old, next) ? undefined : { from: old, to: next };
      },
      estimate: async (from) =>
        (await meter.weigh(resolve(from), new AbortController().signal)) ?? null,
      rebuild: (to, signal) =>
        rebuildEngineAt(context.environment, engineHomeOf(settings.config(), layout), to, signal),
      clear: (from) =>
        clearEngineHome(resolve(from), clearedAgainst(layout, context.config.dataDir, from)),
    },
  };
};

/**
 * The Onart folder: the one that holds the models folder and the engines' root (or the engine's home when it stands alone). A move of
 * it takes each to the place it has below the new folder (`D:\Studio\models` to `F:\Studio\models`, ComfyUI's home with its place in the
 * engines' root), so the structure is kept whatever the folders are called. It has none while they stand in different folders.
 */
const rootRow = (context: FolderMoveContext): FolderRootRow => {
  const { settings, layout } = context;
  const folder = (): string | undefined => {
    const { models, engine } = settings.pathsInForce();
    return models === undefined ? undefined : rootOfFolders(models, engine);
  };
  return {
    folder,
    ends: (from, to) => {
      const base = folder();
      const models = settings.pathsInForce().models;
      const home = engineHomeOf(settings.config(), layout);
      if (base === undefined || models === undefined) {
        return undefined;
      }
      const place = (path: string) => {
        const [before, after] = [placeInRoot(base, path, from), placeInRoot(base, path, to)];
        return before === undefined || after === undefined
          ? undefined
          : { from: before, to: after };
      };
      const [movedModels, movedEngine] = [place(models), place(home)];
      return movedModels === undefined || movedEngine === undefined
        ? undefined
        : { models: movedModels, engine: movedEngine };
    },
    // one write: a stop or a crash never finds the models in one folder and the engine in another
    switchTo: (places) => switchPaths(context, places),
  };
};

/**
 * The longest folder for engines and models the engine's deepest path allows (the figure the installer's folder page and the install's
 * preflight use); undefined off Windows, whose limit it is, and while the engine's files cannot be read.
 */
const engineHeavyLongest = async (layout: RuntimeLayout): Promise<number | undefined> =>
  process.platform === 'win32'
    ? (await engineFolderLimits(resolve(layout.engineResources)).catch(() => undefined))?.local
    : undefined;

/**
 * The move of the models and engine folders (`folders.status | move | cancel | room`) over the gallery's, as one use case: core's
 * `MoveFolder` over infra's files, the data folder's journal and a row per kind. The journal left by a move that did not end is
 * resumed at once, in the background.
 */
const buildFolderMove = (context: FolderMoveContext): MoveFolder => {
  const moveLog = context.log.child({ module: 'folders' });
  const moves = makeMoveFolder({
    gallery: context.galleryMove,
    rows: { models: modelsRow(context), engine: engineRow(context) },
    root: rootRow(context),
    files: withoutRecords(context.files ?? makeGalleryFiles()),
    fit: makeFolderFit({ longest: () => engineHeavyLongest(context.layout) }),
    disk: context.disk,
    journal: context.journal,
    bus: context.bus,
    clock: systemClock,
    onFailure: (error) => {
      moveLog.error({ err: error }, 'a folder move failed');
    },
  });
  void moves.resume();
  return moves;
};

/** What both moves are built from: the folder move's context besides the gallery move it is built over, and the database the gallery's rows are in. */
export type MovesContext = Omit<FolderMoveContext, 'galleryMove' | 'disk' | 'journal'> & {
  database: StudioDatabase;
};

/**
 * The gallery's move and the move of the models and engine folders, which refuse each other: one move at a time across the kinds.
 */
export const buildMoves = (
  context: MovesContext,
): { galleryMove: MoveGallery; folderMove: MoveFolder } => {
  const folderMoveRef: { current?: MoveFolder } = {};
  // one disk and one journal: only one move runs at a time, and the journal holds the one in flight
  const clearing = {
    disk: makeFolderDisk(),
    journal: makeMoveJournal(journalFile(context.config.dataDir)),
  };
  const galleryMove = buildGalleryMove({
    ...context,
    ...clearing,
    otherMoveRuns: () => folderMoveRef.current?.running() === true,
  });
  const folderMove = buildFolderMove({ ...context, ...clearing, galleryMove });
  folderMoveRef.current = folderMove;
  return { galleryMove, folderMove };
};
