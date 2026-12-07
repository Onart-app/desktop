import { workspacePlace } from '@onart/contracts';
import { makeOpenKnownFolder } from '@onart/core';

import type { RouterContext } from './router-context.ts';

/**
 * `settings.openFolder`: Explorer on a folder of a path row, but only one the studio names itself: the gallery, models and engine folders in
 * force, the data folder, a project's root, a workspace's place. Any other path is `NOT_FOUND` and nothing opens; the opener also refuses a
 * name that is no existing folder and creates nothing.
 */
export const buildOpenFolder = ({
  folderOpener,
  settings,
  config,
  stores,
}: Pick<RouterContext, 'folderOpener' | 'settings' | 'config' | 'stores'>) =>
  makeOpenKnownFolder({
    open: (path) => folderOpener.open(path),
    known: () => {
      const forced = settings.pathsInForce();
      const { gallery } = forced;
      return [
        forced.gallery,
        forced.models,
        forced.engine,
        config.dataDir,
        ...stores.projects.list().map((project) => project.outputRoot.win),
        ...stores.workspaces.list().map((workspace) => workspacePlace(workspace, gallery)),
      ].filter(
        (folder): folder is string => folder !== undefined && folder !== null && folder !== '',
      );
    },
  });
