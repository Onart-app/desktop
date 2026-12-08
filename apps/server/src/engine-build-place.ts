import { stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { AppError, sameFolder } from '@onart/contracts';
import { findReusableBuilds } from '@onart/core';
import { asideHomeOf, lockSha256, readEnginePins, relocateBuild, TORCH_BUILDS } from '@onart/infra';

import {
  ENGINES_FOLDER,
  engineHomeOf,
  isEnginesFolder,
  installedEngine,
  otherLayoutRoot,
} from './engine-home.ts';
import { checkPaths, isDriveRoot } from './paths-policy.ts';
import { sharedEngineHomes, siblingHomes } from './shared-engines.ts';

import type { StudioConfig } from './config.ts';
import type { PathRefusal } from './paths-policy.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { AdoptionSources, BuildTrash } from '@onart/core';
import type { TorchBuild } from '@onart/contracts';
import type { Logger } from 'pino';

/** What the place of a new engine build is judged and found by. */
export interface BuildPlaceContext {
  readonly settings: { config(): StudioConfig };
  readonly layout: RuntimeLayout;
  readonly log: Logger;
  /** Where a build the studio no longer needs goes: the Recycle Bin, never a delete outright. */
  readonly trash: BuildTrash;
  /** The install record of a build as core reads it. */
  readonly read: AdoptionSources['read'];
  /** What the app pins for a torch build. */
  readonly shipped: AdoptionSources['shipped'];
}

/** Where the engine of a run is built or found, and whether this run made that folder. */
export interface BuildPlace {
  readonly home: string;
  /** True when the run builds the folder itself: a failure or a refused switch sends it to the trash. */
  readonly made: boolean;
}

/** Why `paths.engine` may not name `home` now, judged as `settings.set` would judge it; undefined when it may. */
const refusalOfHome = (context: BuildPlaceContext, home: string): PathRefusal | undefined => {
  const config = context.settings.config();
  return checkPaths({
    config,
    layout: context.layout,
    candidate: { ...config.paths, engine: home },
    keys: ['engine'],
    engineHome: engineHomeOf(config, context.layout),
  });
};

/**
 * The folder new ComfyUI builds go in for the home in use `home`: an `engines` folder used as the home itself (an older layout), the
 * `engines` folder the home stands in, or the home's parent while that parent is a good engines root; else `<parent>\engines` (the
 * parent is the Onart folder, which holds the models, or a whole drive), so the models beside the engines never refuse a build.
 */
const buildsRootOf = (context: BuildPlaceContext, home: string): string => {
  const own = resolve(home);
  if (isEnginesFolder(own)) {
    return own;
  }
  const parent = dirname(own);
  if (isEnginesFolder(parent)) {
    return parent;
  }
  const fits = !isDriveRoot(parent) && refusalOfHome(context, join(parent, 'comfy')) === undefined;
  return fits ? parent : join(parent, ENGINES_FOLDER);
};

/**
 * Whether a first install into `home` builds in a folder of its own inside it: `home` is an `engines` folder with no engine installed
 * (the Onart folder's layout), where every build is a `comfy-v…` folder.
 */
export const buildsInEngines = async (home: string): Promise<boolean> =>
  isEnginesFolder(home) && (await installedEngine(home)) === undefined;

/** The start refusal of a build whose folder the folder rules refuse: typed for the window, with the folders it names. */
const folderRefused = (refusal: PathRefusal, path: string): AppError =>
  new AppError('INVALID_INPUT', refusal.message, {
    details: {
      problems: [
        {
          kind: 'folder',
          path,
          reason: refusal.reason,
          ...(refusal.what === undefined ? {} : { what: refusal.what }),
          ...(refusal.at === undefined ? {} : { at: refusal.at }),
        },
      ],
    },
  });

/**
 * The builds a run may take: in the folder builds go to, and, when that is an Onart folder's `engines`, in the Onart folder itself
 * (never a drive's top).
 */
const candidatesOf = async (root: string, home: string): Promise<string[]> => {
  const older = isEnginesFolder(root) ? otherLayoutRoot(root) : undefined;
  return [
    ...(await siblingHomes(root, home)),
    ...(older === undefined ? [] : await siblingHomes(older, home)),
  ];
};

/** When the build's install record was written: the newer record is the newer build. */
const recordedAt = async (home: string): Promise<number> =>
  (await stat(join(home, 'install.json')).catch(() => undefined))?.mtimeMs ?? 0;

/** Sends a build to the trash and says where it went in the log. */
export const trashBuild = async (context: BuildPlaceContext, folder: string): Promise<void> => {
  const went = await context.trash(folder);
  if (went === 'recycled') {
    context.log.info({ folder }, 'an engine build went to the Recycle Bin');
  } else {
    context.log.warn({ folder }, 'an engine build could not go to the Recycle Bin and stays');
  }
};

/**
 * The place of the engine a run builds or takes, for the home in use `home` and the torch build `build`: the folder builds go to
 * ({@link buildsRootOf}) is judged first, as `paths.engine` would be, so a refused place builds nothing; then the newest finished build
 * of the same identity already on disk is taken (moved into the folder builds go to when it stands elsewhere on the drive), and the
 * other finished copies of it go to the trash; with none, a new folder is named there.
 * @throws {AppError} `INVALID_INPUT` with a `folder` problem when the folder rules refuse the place; nothing is touched then.
 */
export const placeBuild = async (
  context: BuildPlaceContext,
  home: string,
  build: TorchBuild,
): Promise<BuildPlace> => {
  const resources = resolve(context.layout.engineResources);
  const root = buildsRootOf(context, home);
  const pins = await readEnginePins(resources);
  const lock = await lockSha256(join(resources, TORCH_BUILDS[build].lock));
  const target = asideHomeOf(root, home, { tag: pins.comfyui.tag, lock });
  const refusal = refusalOfHome(context, target);
  if (refusal !== undefined) {
    throw folderRefused(refusal, target);
  }
  const kept = await sharedEngineHomes(context.settings.config(), context.layout);
  const found = await findReusableBuilds(
    {
      siblings: () => candidatesOf(root, home),
      read: context.read,
      shipped: context.shipped,
      recordedAt,
      inPlace: (one) => sameFolder(dirname(one), root),
      kept: (one) => kept.some((other) => sameFolder(other, one)),
    },
    build,
  );
  for (const duplicate of found.duplicates) {
    await trashBuild(context, duplicate);
  }
  if (found.taken === undefined) {
    return { home: target, made: true };
  }
  if (sameFolder(dirname(found.taken), root)) {
    context.log.info({ home: found.taken }, 'a finished engine build is taken as it is');
    return { home: found.taken, made: false };
  }
  await relocateBuild(found.taken, target);
  context.log.info(
    { from: found.taken, to: target },
    'a finished engine build moved into the engines folder',
  );
  return { home: target, made: false };
};
