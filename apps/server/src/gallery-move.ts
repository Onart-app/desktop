import { queueHasWork, STUDIO_AT_WORK } from '@onart/contracts';
import { ACTIVE_JOB_STATES, makeMoveGallery } from '@onart/core';
import { makeGalleryFiles, makeSqliteGalleryStore, systemClock } from '@onart/infra';

import { engineHomeOf } from './engine-home.ts';
import { checkPaths } from './paths-policy.ts';
import { galleryFolder } from './trash.ts';

import type { RuntimeLayout } from './runtime-layout.ts';
import type { SettingsStore } from './settings.ts';
import type { Stores } from './stores.ts';
import type {
  EventBus,
  FolderDisk,
  GalleryFiles,
  GalleryQueue,
  MoveGallery,
  MoveJournal,
  Scheduler,
} from '@onart/core';
import type { StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/** What the gallery move is built from. */
export interface GalleryMoveContext {
  layout: RuntimeLayout;
  /** The live settings: `paths.gallery` and the other folders the new one is judged against. */
  settings: SettingsStore;
  stores: Stores;
  database: StudioDatabase;
  scheduler: Scheduler;
  bus: EventBus;
  log: Logger;
  /** The file side; infra's real one unless a test brings its own. */
  files?: GalleryFiles | undefined;
  /** What the clear of the old folder deletes through, and the record of the move in flight: the folder moves' own, shared with them. */
  disk: FolderDisk;
  journal: MoveJournal;
  /** Whether a move of the models or engine folder runs: the gallery then does not start (one move at a time). */
  otherMoveRuns?: (() => boolean) | undefined;
}

/**
 * The job queue as the move uses it: idle to start, held while it runs, released as it was. A local procedure's job
 * is off the lane, so only its row shows it; no new one starts during the move (`galleryMove.guard` on its submit).
 */
export const queueFor = (scheduler: Scheduler, jobs: Stores['jobs']): GalleryQueue => ({
  busy: () => {
    const live = jobs.list({ states: ACTIVE_JOB_STATES, limit: 1 });
    return !queueHasWork(scheduler.status()) && live.length === 0 ? undefined : STUDIO_AT_WORK;
  },
  pause: () => {
    const wasPaused = scheduler.status().paused;
    scheduler.hold();
    // a queue the user had paused stays paused
    return () => {
      if (!wasPaused) {
        scheduler.resume();
      }
    };
  },
});

/**
 * The gallery move behind `gallery.status | move`: core's `MoveGallery` over
 * infra's files and SQLite store. The new folder is judged by the very check `settings.set` applies
 * to `paths.gallery`, and becomes `paths.gallery` through that one write path once the rows moved; the old folder is then cleared
 * through the folder moves' disk and journal.
 */
export const buildGalleryMove = (context: GalleryMoveContext): MoveGallery => {
  const { layout, settings, stores, database, scheduler, bus, log } = context;
  const moveLog = log.child({ module: 'projects' });
  return makeMoveGallery({
    projects: stores.projects,
    files: context.files ?? makeGalleryFiles(),
    store: makeSqliteGalleryStore(database.db),
    disk: context.disk,
    journal: context.journal,
    queue: queueFor(scheduler, stores.jobs),
    bus,
    clock: systemClock,
    gallery: () => galleryFolder(settings.config()),
    judge: (folder) => {
      const now = settings.config();
      return checkPaths({
        config: now,
        layout,
        candidate: { ...now.paths, gallery: folder },
        keys: ['gallery'],
        engineHome: engineHomeOf(now, layout),
      });
    },
    saveGallery: async (folder) => {
      await settings.set({ paths: { gallery: folder } });
    },
    otherMoveRuns: context.otherMoveRuns,
    onFailure: (error) => {
      moveLog.error({ err: error }, 'the gallery move failed');
    },
  });
};
