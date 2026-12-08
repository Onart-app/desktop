import { join } from 'node:path';

import { makeEnsureSandboxProject, makeEnsureWorkspaceFolders, SANDBOX_SLUG } from '@onart/core';
import { ownedFolder, randomIds, systemClock } from '@onart/infra';

import { buildEnsureCollection } from './build-router-gallery.ts';
import { galleryFolder } from './trash.ts';

import type { AddProjectContext } from './build-router-gallery.ts';
import type { StudioConfig } from './config.ts';
import type { Stores } from './stores.ts';
import type { EnsureCollection } from '@onart/core';
import type { Logger } from 'pino';

/** Gives a studio with no project at all the sandbox project (`<gallery>\sandbox`, the gallery in force). */
const ensureSandbox = async (live: StudioConfig, stores: Stores, log: Logger): Promise<void> => {
  const root = join(galleryFolder(live), SANDBOX_SLUG);
  const { projects, workspaces } = stores;
  const sandbox = await makeEnsureSandboxProject({
    projects,
    workspaces,
    ids: randomIds,
    clock: systemClock,
    root,
  })();
  if (sandbox !== undefined) {
    // the gallery and the project folder, each marked when made now; a folder that was there gets none
    await ownedFolder(galleryFolder(live));
    await ownedFolder(root);
    log
      .child({ module: 'projects' })
      .info({ projectId: sandbox.id, root }, 'sandbox project created');
  }
};

/** Gives each normal workspace without a default folder its folder in the gallery; logs the ones it gave. */
const ensureWorkspaceFolders = (stores: Stores, config: StudioConfig, log: Logger): void => {
  const given = makeEnsureWorkspaceFolders({
    workspaces: stores.workspaces,
    projects: stores.projects,
    gallery: () => galleryFolder(config),
  })();
  if (given > 0) {
    log.child({ module: 'projects' }).info({ given }, 'workspace folders created');
  }
};

/** Gives each normal workspace that holds no project its empty one (a studio from before the rule, a workspace emptied some other way). */
const ensureCollections = async (
  stores: Stores,
  ensureCollection: EnsureCollection,
  log: Logger,
): Promise<void> => {
  const made = await Promise.all(
    stores.workspaces.list().map((workspace) => ensureCollection(workspace.id)),
  );
  const given = made.filter((project) => project !== undefined).length;
  if (given > 0) {
    log.child({ module: 'projects' }).info({ given }, 'empty projects created');
  }
};

/**
 * The start steps over the projects: the sandbox of a studio with none, each normal workspace's default folder, then an empty
 * project for each workspace that holds none.
 */
export const ensureStartProjects = async (
  context: AddProjectContext,
  log: Logger,
): Promise<void> => {
  const { stores } = context;
  const live = context.settings.config();
  await ensureSandbox(live, stores, log);
  ensureWorkspaceFolders(stores, live, log);
  await ensureCollections(stores, buildEnsureCollection(context), log);
};
