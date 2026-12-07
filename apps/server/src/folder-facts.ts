import { makeFolderFacts } from '@onart/core';
import { makeFolderMeter, systemClock } from '@onart/infra';

import type { EventType } from '@onart/contracts';
import type { Clock, EventBus, FolderFacts, FolderKey, FolderMeter } from '@onart/core';
import type { Logger } from 'pino';
import type { SettingsStore } from './settings.ts';

/** The events that say the files of a folder changed: a frame made, a gallery moved, a model or LoRA file downloaded or deleted, the engine installed. */
const CHANGES: Partial<Record<EventType, FolderKey>> = {
  'frame.created': 'gallery',
  'gallery.move': 'gallery',
  'models.download': 'models',
  'models.files': 'models',
  'loras.download': 'models',
  'llm.download': 'models',
  'environment.status': 'engine',
};

/**
 * The facts of the «Теки» section (`settings.folders`): the folders in force from the settings, the real walk of the disk unless a
 * test brings its own meter, and a weighing that ends announced as a settings change so the clients read the folders again.
 * The figure of a folder is marked changed by the events of {@link CHANGES}. The pause between two weighings of a folder runs on
 * `clock` (the system's unless a test moves time by hand).
 */
export const buildFolderFacts = (
  {
    settings,
    bus,
    log,
    clock = systemClock,
  }: {
    settings: Pick<SettingsStore, 'pathsInForce' | 'announce' | 'config'>;
    bus: EventBus;
    log: Logger;
    clock?: Clock;
  },
  meter: FolderMeter = makeFolderMeter(),
): FolderFacts => {
  const facts = makeFolderFacts({
    meter,
    clock,
    folders: settings.pathsInForce,
    dataDir: () => settings.config().dataDir,
    onWeighed: settings.announce,
    onError: (error) => {
      log.child({ module: 'folders' }).error({ err: error }, 'a folder could not be weighed');
    },
  });
  bus.subscribe((event) => {
    const key = CHANGES[event.type];
    if (key !== undefined) {
      facts.changed(key);
    }
  });
  return facts;
};
