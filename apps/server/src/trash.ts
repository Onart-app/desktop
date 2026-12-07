import { join } from 'node:path';

import {
  GALLERY_FOLDER,
  makeEndEmptyTombstones,
  makeKeepJournal,
  makeReconcileMoves,
  TRASH_FOLDER,
} from '@onart/core';
import { makeSessionFolders, makeTrashDisk, systemClock } from '@onart/infra';

import type { StudioConfig } from './config.ts';
import type { Stores } from './stores.ts';
import type { TrashPlaces } from '@onart/core';
import type { Logger } from 'pino';

/** The gallery when `paths.gallery` is unset: `<data-dir>\projects`, the one place that says so. */
export const defaultGalleryFolder = (dataDir: string): string => join(dataDir, GALLERY_FOLDER);

/**
 * The folder the gallery is in now: `paths.gallery`, else `<data-dir>\projects`, where the sandbox project lives. Projects
 * the user put elsewhere are not in the gallery and do not move with it.
 */
export const galleryFolder = (config: StudioConfig): string =>
  config.paths.gallery ?? defaultGalleryFolder(config.dataDir);

/** The gallery's shared trash `<gallery>\_trash` of the config in force. */
export const galleryTrashFolder = (config: StudioConfig): string =>
  join(galleryFolder(config), TRASH_FOLDER);

/** Where the studio's trash folders lie: the gallery in force, read at each call, and the sessions'. */
export const trashPlaces = (config: StudioConfig, live: () => StudioConfig): TrashPlaces => ({
  gallery: () => galleryFolder(live()),
  sessions: makeSessionFolders(config.dataDir),
});

/**
 * Runs one start-up step that answers counts: one log line when any count is above zero, and a failure logged, never thrown, so
 * it never stops the studio (what was left is tried again on the next start).
 */
const logCounts = async (
  log: Logger,
  run: () => Promise<object>,
  words: { readonly done: string; readonly failed: string },
): Promise<void> => {
  try {
    const report = await run();
    if (Object.values(report).some((count) => typeof count === 'number' && count > 0)) {
      const counts: Record<string, unknown> = { ...report };
      log.info(counts, words.done);
    }
  } catch (error) {
    log.error({ err: error }, words.failed);
  }
};

/**
 * Ends the tombstones that hold no trashed frame any more (a crash between their last frame and their end, a project sent to
 * the trash with no frame, a soft one whose references waited out their keep). A failure is logged and never stops the studio:
 * what was left is tried again on the next start.
 */
const endEmptyTombstonesAtStart = async (
  stores: Pick<Stores, 'frames' | 'assets' | 'files' | 'projects'>,
  logger: Logger,
): Promise<void> => {
  const log = logger.child({ module: 'frames' });
  const end = makeEndEmptyTombstones({
    frames: stores.frames,
    assets: stores.assets,
    files: stores.files,
    projects: stores.projects,
    clock: systemClock,
    warn: (message, details) => {
      log.warn(details, message);
    },
  });
  await logCounts(log, async () => ({ tombstones: await end() }), {
    done: 'the projects in the trash that held no frame any more were ended',
    failed: 'the projects in the trash that held no frame any more could not be ended',
  });
};

/**
 * Removes the temp files a crash left in the gallery's shared trash (a copy across drives writes `<name>.<8 hex>.part` beside
 * its target first). A failure is logged and never stops the studio: they go at the next start.
 */
const sweepTrashTempsAtStart = async (
  files: Pick<Stores['files'], 'removeTemps'>,
  config: StudioConfig,
  logger: Logger,
): Promise<void> => {
  const log = logger.child({ module: 'frames' });
  try {
    const removed = await files.removeTemps(galleryTrashFolder(config));
    if (removed > 0) {
      log.info({ removed }, 'temp files a crash left in the shared trash were removed');
    }
  } catch (error) {
    log.error({ err: error }, 'the shared trash could not be swept of temp files');
  }
};

/**
 * Puts the files of a move a crash cut short back where their rows name them: a frame's row records a trash, a restore or a move
 * before its files go, and keeps the record until the row itself is written; a reference's row does the same for its move, and a keep
 * from the anonymous session is recorded in `studio_meta` (its own row is gone at a start). One log line says what was found; a mark whose drive is
 * not there stays, and is tried again on the next start. A failure is logged and never stops the studio.
 */
const reconcileMovesAtStart = async (
  stores: Pick<Stores, 'frames' | 'assets' | 'files' | 'meta' | 'turns'>,
  logger: Logger,
): Promise<void> => {
  const log = logger.child({ module: 'frames' });
  const reconcile = makeReconcileMoves({
    frames: stores.frames,
    assets: stores.assets,
    keeps: makeKeepJournal(stores.meta),
    turns: stores.turns,
    files: stores.files,
    disk: makeTrashDisk(),
    warn: (message, details) => {
      log.warn(details, message);
    },
  });
  await logCounts(log, reconcile, {
    done: 'file moves a crash cut short were put right',
    failed: 'the file moves a crash cut short could not be put right',
  });
};

/**
 * The start-up steps over the stored data, before anything is served: the reconcile of the file moves a crash cut short,
 * the end of the tombstones that hold no frame, then the sweep of the shared trash's temp files. None stops the studio on a
 * failure.
 */
export const prepareStoredData = async (
  stores: Pick<Stores, 'frames' | 'assets' | 'files' | 'projects' | 'meta' | 'turns'>,
  config: StudioConfig,
  log: Logger,
): Promise<void> => {
  await reconcileMovesAtStart(stores, log);
  await endEmptyTombstonesAtStart(stores, log);
  await sweepTrashTempsAtStart(stores.files, config, log);
};
