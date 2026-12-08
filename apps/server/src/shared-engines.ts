import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { sameFolder } from '@onart/contracts';
import {
  listSharingConfigs,
  MODELS_ROOT_RECORD_FILE,
  registerSharingConfig,
  unregisterSharingConfig,
} from '@onart/infra';
import { z } from 'zod';

import { isComfyHomeName, otherLayoutRoot, sharedRootOf } from './engine-home.ts';
import { catalogRoots, comfyDesktopFolders, modelRoots, modelRootsKey } from './model-roots.ts';
import { within } from './paths-policy.ts';

import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { EventBus } from '@onart/core';
import type { Logger } from 'pino';

/** The folders directly in `folder` (none for one that is not there), hidden ones left out: the holding folder of a delete is one. */
export const subfolders = async (folder: string): Promise<string[]> =>
  (await readdir(folder, { withFileTypes: true }).catch(() => [])) // a root not made yet holds nothing
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name);

/** The ComfyUI homes in an engines' root, beside the one in use `home` (which is left out). */
export const siblingHomes = async (root: string, home: string): Promise<string[]> => {
  const own = home.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();
  return (await subfolders(root))
    .filter((name) => isComfyHomeName(name))
    .map((name) => join(root, name))
    .filter((path) => path.toLowerCase() !== own);
};

/** The part of another copy's `config.json` this reads: the engine home it names. */
const ConfigEngineSchema = z.object({ paths: z.object({ engine: z.string().min(1) }) });

/** The engine home a config file names, or undefined when it names none or cannot be read: such a config spares nothing. */
const engineOfConfig = async (file: string): Promise<string | undefined> => {
  try {
    const parsed = ConfigEngineSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
    return parsed.success ? parsed.data.paths.engine : undefined;
  } catch {
    return undefined; // a config another copy is writing or that is gone names no home we must keep
  }
};

/**
 * Lists this studio's config file in the record of the engines' root it shares ({@link sharedRootOf}: the parent of the home its
 * config names, else an installed app's own engine folder), so another copy of Onart that shares the root knows which builds this
 * one uses. A repo checkout with no home named shares none. A failure is returned, not thrown, since a record that could not be
 * written costs only the other copy's sparing.
 */
export const registerEngineRoot = async (
  config: StudioConfig,
  layout: RuntimeLayout,
): Promise<void> => {
  const root = sharedRootOf(config, layout);
  if (root !== undefined) {
    await registerSharingConfig(root, join(config.dataDir, 'config.json'));
  }
};

/**
 * Lists this studio's config file in the record of the models folder it uses (`paths.models`, else its own models folder), so the
 * uninstaller of another copy of Onart never offers the models this one reads. A folder that is not there yet gets no record.
 */
export const registerModelsRoot = async (config: StudioConfig): Promise<void> => {
  const folder = modelRoots(config)[0];
  // a library of another program (Comfy Desktop's) or a read-only root is read, never written into
  const foreign =
    catalogRoots(config)[0]?.readOnly === true ||
    (folder !== undefined && comfyDesktopFolders().some((other) => within(folder, other)));
  if (
    folder !== undefined &&
    !foreign &&
    (await stat(folder).catch(() => undefined))?.isDirectory() === true
  ) {
    await registerSharingConfig(
      folder,
      join(config.dataDir, 'config.json'),
      MODELS_ROOT_RECORD_FILE,
    );
  }
};

/** The key two spellings of one config file share: resolved and lower-cased (Windows paths are case-insensitive). */
const configKey = (file: string): string => resolve(file).toLowerCase();

/**
 * The folder of another copy of Onart (the one its data folder stands in) that the record `record` of `root` lists, or undefined
 * when it lists only this studio, or nobody.
 */
export const otherCopyIn = async (
  root: string,
  record: string,
  config: StudioConfig,
): Promise<string | undefined> => {
  const own = configKey(join(config.dataDir, 'config.json'));
  const other = (await listSharingConfigs(root, record)).find((file) => configKey(file) !== own);
  return other === undefined ? undefined : dirname(dirname(other));
};

/** Whether the folder `after` names is not the one `before` named, which the studio then left. */
const left = (before: string | undefined, after: string | undefined): before is string =>
  before !== undefined && (after === undefined || !sameFolder(before, after));

/**
 * Takes the studio out of the records of the folders it left between the configs `before` and `after` (the models folder, the
 * engines' root), so a record never lists a copy that no longer uses its folder, and a folder left empty can go.
 */
export const unlistLeftRoots = async (
  before: StudioConfig,
  after: StudioConfig,
  layout: RuntimeLayout,
): Promise<void> => {
  const file = join(after.dataDir, 'config.json');
  const models = modelRoots(before)[0];
  if (left(models, modelRoots(after)[0])) {
    await unregisterSharingConfig(models, file, MODELS_ROOT_RECORD_FILE);
  }
  const root = sharedRootOf(before, layout);
  if (left(root, sharedRootOf(after, layout))) {
    await unregisterSharingConfig(root, file);
  }
};

/**
 * {@link registerEngineRoot} and {@link registerModelsRoot} for a studio's context: a record that could not be written is logged and
 * nothing else depends on it.
 */
export const listInRoot = async (context: {
  readonly settings: { config(): StudioConfig };
  readonly layout: RuntimeLayout;
  readonly log: Logger;
}): Promise<void> => {
  await registerEngineRoot(context.settings.config(), context.layout).catch((error: unknown) => {
    context.log.warn({ err: error }, 'the engines’ root could not list this studio’s config');
  });
  await registerModelsRoot(context.settings.config()).catch((error: unknown) => {
    context.log.warn({ err: error }, 'the models folder could not list this studio’s config');
  });
};

/**
 * Keeps the records in step whenever the models folder or the engines' root changes while the studio runs (a move, a typed
 * folder): the studio leaves the records of the folders it left and is listed in the new ones, so no record lags until the next
 * start. Returns the unsubscribe.
 */
export const keepModelsRootListed = (context: {
  readonly bus: Pick<EventBus, 'subscribe'>;
  readonly settings: { config(): StudioConfig };
  readonly layout: RuntimeLayout;
  readonly log: Logger;
}): (() => void) => {
  const keyOf = (config: StudioConfig): string =>
    JSON.stringify([modelRootsKey(config), sharedRootOf(config, context.layout)]);
  let previous = context.settings.config();
  return context.bus.subscribe((event) => {
    const now = context.settings.config();
    if (event.type === 'settings.changed' && keyOf(now) !== keyOf(previous)) {
      const before = previous;
      previous = now;
      void unlistLeftRoots(before, now, context.layout)
        .catch((error: unknown) => {
          context.log.warn({ err: error }, 'a folder the studio left could not unlist its config');
        })
        .then(() => listInRoot(context));
    }
  });
};

/**
 * The engine homes every copy listed in the root's records names (its own and the one at {@link otherLayoutRoot}, where a copy on
 * the other layout of an Onart folder is listed), read from each config now (the key is
 * live): the builds the old-build sweep, the removal after a switch and an install's reuse must spare. A config without the key, or
 * one that is gone, spares nothing.
 */
export const sharedEngineHomes = async (
  config: StudioConfig,
  layout: RuntimeLayout,
): Promise<string[]> => {
  const root = sharedRootOf(config, layout);
  if (root === undefined) {
    return [];
  }
  const other = otherLayoutRoot(root);
  const roots = other === undefined ? [root] : [root, other];
  const configs = await Promise.all(roots.map((one) => listSharingConfigs(one)));
  const homes = await Promise.all(configs.flat().map(engineOfConfig));
  return homes.filter((home): home is string => home !== undefined);
};
