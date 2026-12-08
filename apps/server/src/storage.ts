import { basename, resolve } from 'node:path';

import {
  folderKey,
  makeRemoveBuild,
  makeStorageCount,
  makeTrashActs,
  makeTrashSweep,
  placeKey,
} from '@onart/core';
import { STORAGE_KINDS } from '@onart/contracts';
import {
  makeFolderMeter,
  removeEngineBuild,
  removeLlamaBuild,
  removeWheels,
  systemClock,
  systemTimers,
  wheelsFolderOf,
} from '@onart/infra';

import { storageFiles } from './deletion-inventory.ts';
import { engineHomeOf, isComfyHomeName } from './engine-home.ts';
import { clearedAgainst } from './folder-move.ts';
import { sweepAtStart } from './start-sweep.ts';
import { listPlaces } from './storage-places.ts';
import { makeWheelsSweep } from './wheels-sweep.ts';

import type { OldBuilds } from './old-builds.ts';
import type { InventoryContext } from './deletion-inventory.ts';
import type { StorageRoutes } from './rpc/storage-router.ts';
import type { SettingsStore } from './settings.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { StudioConfig } from './config.ts';
import type { Stores } from './stores.ts';
import type { EventType, StorageKind, StudioEvent } from '@onart/contracts';
import type {
  BuildRemover,
  DiskWalker,
  DriveProbe,
  EventBus,
  PlaceList,
  PurgeFrames,
  StorageCount,
  Timers,
} from '@onart/core';
import type { Logger } from 'pino';

/** The doors that read the disk for the count: the walk of folders and the room of drives. */
export interface StorageDoors {
  readonly walker: DiskWalker;
  readonly drives: DriveProbe;
  /** Whether the studio removes what it made and no longer needs at its start (old engine builds, crash leftovers): the real studio's, never a test's. */
  readonly sweepAtStart?: boolean | undefined;
  /** The removal of a build folder; the engines' own removal (their records, their markers) unless a test brings one. */
  readonly remover?: BuildRemover | undefined;
}

/**
 * The real doors of the user's own studio (`main.ts`): infra's folder meter. A process started with `--port` is a test's, an agent's
 * or a world's studio and gets none, so it never walks the disk of the PC (the engines' folder is the user's).
 */
export const productionStorage = (
  config: Pick<StudioConfig, 'portPinned'>,
): StorageDoors | undefined => {
  if (config.portPinned) {
    return undefined;
  }
  const meter = makeFolderMeter();
  return { walker: meter, drives: meter, sweepAtStart: true };
};

/** The disk usage, wired: its routes, and the stop that goes with the studio's. */
export interface WiredStorage {
  readonly routes: StorageRoutes;
  /** Ends the counting and the daily check; waits for the work that runs. */
  stop(): Promise<void>;
}

/** What {@link buildStorage} is built from. */
export interface StorageContext {
  readonly settings: Pick<SettingsStore, 'config' | 'pathsInForce'>;
  readonly layout: RuntimeLayout;
  readonly stores: Pick<Stores, 'projects' | 'workspaces' | 'projectActivity' | 'frames'>;
  readonly bus: EventBus;
  readonly log: Logger;
  /** The router, built: its `purgeFrames` is the frames' own purge, guarded while the gallery moves. */
  readonly router: { readonly purgeFrames: PurgeFrames };
  /** Real timers unless a test moves time by hand. */
  readonly timers?: Timers | undefined;
  /** The doors that read the disk; absent, the studio counts nothing (its usage stays empty). */
  readonly storage?: StorageDoors | undefined;
  /** What the catalogs know of the model files: read inside each count to cut the model rows; absent, a studio shows no model rows. */
  readonly inventory?: InventoryContext | undefined;
  /** Whether an engine install, update or sync runs now: the builds beside the one in force are then not removable. */
  readonly engineBusy?: (() => boolean) | undefined;
  /** Where an engine update hands the build it replaced: bound here to the removal act. */
  readonly oldBuilds?: OldBuilds | undefined;
}

/** Stands for the doors of a studio that has none: nothing counts, so nothing asks them. */
const IDLE_DOORS: StorageDoors = {
  walker: { walk: () => Promise.resolve(undefined) },
  drives: { read: () => Promise.resolve(undefined) },
};

/** The kinds of model that the engine's download of a post-processing model and a delete of a diffusion model touch. */
const IMAGE_AND_HELPER: readonly StorageKind[] = ['diffusion', 'helper'];

/** The event data each rule reads. */
type DataOf<T extends EventType> = Extract<StudioEvent, { type: T }>['data'];

/**
 * What each event says about the disk: the kinds of place it changed. A download counts when it ends, a frame act when it moves files
 * (a vote, a star or a comment carries its frames and moves nothing), a gallery move when it is over, a gallery import when it ended well. The progress events and the
 * studio's own `storage.changed` are not here, so a download in flight never makes a count.
 */
const RULES: { [T in EventType]?: (data: DataOf<T>) => readonly StorageKind[] } = {
  'models.download': ({ state }) => (state === 'downloaded' ? IMAGE_AND_HELPER : []),
  'models.files': () => IMAGE_AND_HELPER,
  'loras.download': ({ state }) => (state === 'downloaded' ? ['lora'] : []),
  'loras.hub': () => ['lora'],
  'llm.download': ({ state }) => (state === 'downloaded' ? ['llm'] : []),
  'llm.hub': ({ what }) => (what === 'installed' ? ['llm'] : []),
  'helpers.download': ({ state }) => (state === 'downloaded' ? ['helper'] : []),
  'helpers.hub': ({ what }) => (what === 'installed' ? ['helper'] : []),
  'frame.updated': ({ frames }) => (frames === undefined ? ['trash', 'project'] : []),
  'project.created': () => ['project'],
  'project.deleted': () => ['project', 'trash'],
  'workspace.changed': () => ['project'],
  'gallery.move': ({ state }) => (state === 'moving' ? [] : ['project', 'trash']),
  'transfer.status': (status) =>
    status.state === 'done' && status.act === 'import' ? ['project'] : [],
  // an install that ends well takes its wheels with it, one that stops leaves them
  'environment.status': ({ state }) => {
    if (state === 'installing') {
      return [];
    }
    return state === 'installed' ? ['engine', 'cache'] : ['cache'];
  },
};

/** The kinds an event asks to be counted again; none for an event that moves nothing on the disk. */
const kindsOf = (event: StudioEvent): readonly StorageKind[] => {
  const rule = RULES[event.type] as ((data: unknown) => readonly StorageKind[]) | undefined;
  return rule?.(event.data) ?? [];
};

/**
 * Counts again after the events of {@link RULES}; a changed folder (the models, the engine, the gallery) is another set of places,
 * so all of them are counted again.
 */
const countOnChanges = (
  bus: EventBus,
  settings: Pick<SettingsStore, 'pathsInForce'>,
  count: Pick<StorageCount, 'changed'>,
): void => {
  const folders = (): string => JSON.stringify(settings.pathsInForce());
  let known = folders();
  bus.subscribe((event) => {
    const kinds = kindsOf(event);
    if (kinds.length > 0) {
      count.changed(kinds);
    }
    if (event.type === 'settings.changed' && known !== folders()) {
      known = folders();
      count.changed(STORAGE_KINDS);
    }
  });
};

/**
 * The engines' own removal of a build: ComfyUI's by its install record (cleared against the resources it was copied from), llama.cpp's by
 * its marker; the wheels folder of the home in force is removed whole.
 */
const removerOf =
  (settings: Pick<SettingsStore, 'config'>, layout: RuntimeLayout): BuildRemover =>
  async (folder) => {
    if (folderKey(folder) === folderKey(wheelsFolderOf(engineHomeOf(settings.config(), layout)))) {
      return removeWheels(resolve(folder));
    }
    if (isComfyHomeName(basename(folder))) {
      return removeEngineBuild(
        resolve(folder),
        clearedAgainst(layout, settings.config().dataDir, folder),
      );
    }
    return removeLlamaBuild(folder);
  };

/** The acts that empty the trashes through the guarded purge, and the check of the period the user set. */
const trashOf = ({
  settings,
  stores,
  router,
  places,
  counted,
  timers,
  log,
}: Pick<StorageContext, 'settings' | 'stores' | 'router' | 'log'> & {
  places: PlaceList;
  counted: Pick<StorageCount, 'places' | 'recount'>;
  timers: Timers;
}) => {
  const acts = makeTrashActs({
    frames: stores.frames,
    purge: (input) => router.purgeFrames(input),
    places,
    count: counted,
    clock: systemClock,
    onError: (error, frame) => {
      log.warn({ err: error, frame }, 'a trashed frame could not be deleted for good');
    },
  });
  const sweep = makeTrashSweep({
    acts,
    days: () => settings.config().storage?.trashAfterDays ?? null,
    timers,
    onSwept: ({ purged, bytes }) => {
      log.info({ purged, bytes }, 'the trash was emptied after the period set');
    },
    onError: (error) => {
      log.warn({ err: error }, 'the check of the trash’s period could not run');
    },
  });
  return { acts, sweep };
};

/** The check that removes the wheels a stopped install of the home in force kept, once no install has used them for the set time. */
const wheelsSweepOf = ({
  settings,
  layout,
  engineBusy,
  timers,
  counted,
  log,
}: Pick<StorageContext, 'settings' | 'layout' | 'engineBusy' | 'log'> & {
  counted: Pick<StorageCount, 'recount'>;
  timers: Timers;
}) =>
  makeWheelsSweep({
    home: () => engineHomeOf(settings.config(), layout),
    busy: () => engineBusy?.() === true,
    now: () => systemClock.now().getTime(),
    timers,
    onRemoved: () => {
      log.info('the wheels of a stopped engine install went: no install used them for a while');
      void counted.recount(['cache']);
    },
    onError: (error) => {
      log.warn({ err: error }, 'the check of the engine install’s leftover wheels could not run');
    },
  });

/**
 * Wires the disk usage (spec «Дисковий простір») and starts it: the count over the studio's places, kept in the studio and counted
 * again after the events of {@link RULES} and after a settings change that moves a folder; the acts that empty the trashes through the
 * guarded purge, by hand and after the period the user set (`storage.trashAfterDays`, read live at each daily check). The count is
 * off the GPU lane and off the request path: `storage.usage` answers from the last count. Built last, when the studio is ready.
 */
export const buildStorage = ({
  settings,
  layout,
  stores,
  bus,
  log: studioLog,
  router,
  timers = systemTimers,
  storage,
  inventory,
  engineBusy,
  oldBuilds,
}: StorageContext): WiredStorage => {
  const log = studioLog.child({ module: 'storage' });
  const doors = storage ?? IDLE_DOORS;
  const places = (): ReturnType<typeof listPlaces> =>
    listPlaces({ config: settings.config, layout, stores, engineBusy });
  const count = makeStorageCount({
    walker: doors.walker,
    drives: doors.drives,
    places,
    files: inventory === undefined ? undefined : () => storageFiles(inventory),
    frames: stores.frames,
    clock: systemClock,
    timers,
    bus,
    onError: (error) => {
      log.error({ err: error }, 'the disk usage could not be counted');
    },
  });
  // a studio that counts nothing has nothing to count again after an act
  const counted: Pick<StorageCount, 'places' | 'recount'> =
    storage === undefined
      ? { places: () => count.places(), recount: () => Promise.resolve() }
      : count;
  const removeBuild = makeRemoveBuild({
    places,
    count: counted,
    remover: storage?.remover ?? removerOf(settings, layout),
  });
  if (oldBuilds !== undefined) {
    oldBuilds.remove = async (folder) => (await removeBuild(placeKey('engine', folder))).kept;
  }
  const { acts, sweep } = trashOf({ settings, stores, router, places, counted, timers, log });
  if (storage !== undefined) {
    countOnChanges(bus, settings, count);
    count.start();
    if (storage.sweepAtStart === true) {
      // after the count starts, in the background: the studio answers before any of it ends
      void sweepAtStart({
        places,
        removeBuild,
        config: settings.config,
        layout,
        engineBusy: () => engineBusy?.() === true,
        log,
      });
    }
  }
  sweep.start();
  const wheels = wheelsSweepOf({ settings, layout, engineBusy, timers, counted, log });
  wheels.start();
  return {
    routes: {
      storageUsage: () => count.usage(),
      emptyStorageTrash: () => acts.emptyTrash(),
      removeStorageBuild: ({ key }) => removeBuild(key),
    },
    stop: async () => {
      await sweep.stop();
      await wheels.stop();
      await count.stop();
    },
  };
};
