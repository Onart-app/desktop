import { rootOfFolders, workspacePlace } from '@onart/contracts';
import { makeOpenKnownFolder } from '@onart/core';

import { enginesRootOf } from './engine-home.ts';

import type { RouterContext } from './router-context.ts';

/**
 * `settings.openFolder`: Explorer on a folder of a path row, but only one the studio names itself: the gallery, models and engine folders in
 * force, the engines' root, the Onart folder that holds the models and the engines, the data folder, a project's root, a workspace's place.
 * Any other path is `NOT_FOUND` and nothing opens; the opener also refuses a name that is no existing folder and creates nothing.
 */
export const buildOpenFolder = ({
  folderOpener,
  settings,
  config,
  layout,
  stores,
}: Pick<RouterContext, 'folderOpener' | 'settings' | 'config' | 'layout' | 'stores'>) =>
  makeOpenKnownFolder({
    open: (path) => folderOpener.open(path),
    known: () => {
      const forced = settings.pathsInForce();
      const { gallery } = forced;
      return [
        forced.gallery,
        forced.models,
        forced.engine,
        enginesRootOf(settings.config(), layout),
        forced.models === undefined ? undefined : rootOfFolders(forced.models, forced.engine),
        config.dataDir,
        ...stores.projects.list().map((project) => project.outputRoot.win),
        ...stores.workspaces.list().map((workspace) => workspacePlace(workspace, gallery)),
      ].filter(
        (folder): folder is string => folder !== undefined && folder !== null && folder !== '',
      );
    },
  });
