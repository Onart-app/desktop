import { foldersToTry, holdsAnyRoot, rootIsNamedBy } from '../domain/project-folders.ts';
import { assertInRefs } from '../domain/trash-path.ts';

import type { AssetRepository, FrameFiles } from './ports.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Project } from '@onart/contracts';

/**
 * Removes the folders of a project's root that files left (removed, or moved to another project) empty: the candidates are
 * `foldersToTry(root, left)`, deepest first, each below the root, taken by a non-recursive «only if empty» so a folder that
 * still holds anything stays, and never one that is or holds the root of a project in `others`. The root itself is not one of them.
 * @throws {AppError} `INTERNAL` when the disk refuses a folder for another reason.
 */
export const removeEmptyFolders = async (
  files: Pick<FrameFiles, 'removeEmptyFolder'>,
  root: string,
  left: readonly string[],
  others: readonly string[],
): Promise<void> => {
  for (const folder of foldersToTry(root, left)) {
    if (!holdsAnyRoot(folder, others)) {
      await files.removeEmptyFolder(folder, root);
    }
  }
};

/**
 * The project's asset files below `<root>\.onart\refs` that no other project's asset names (two projects may share a root),
 * each once in any letter case.
 * @throws {AppError} `INTERNAL` for an asset path outside it.
 */
export const ownRefFiles = (assets: AssetRepository, project: Project): string[] =>
  assets
    .listByProject(project.id)
    .map((asset) => assertInRefs(project.outputRoot.win, asset.path.win))
    .filter(
      (path, index, all) =>
        all.findIndex((other) => other.toLowerCase() === path.toLowerCase()) === index &&
        assets.findByPath(path).every((asset) => asset.projectId === project.id),
    );

/**
 * Removes the folders of `project`'s root that `left` (the files it lost or moved out) left empty, as `removeEmptyFolders`,
 * never one that is or holds the root of another live project; then the root itself when it is empty and named as the slug
 * (a root can be the user's own folder). The one clean-up of a project's deletion and of a soft tombstone's end.
 * @throws {AppError} `INTERNAL` when the disk refuses a folder for another reason.
 */
export const clearProjectFolders = async (
  deps: {
    readonly files: Pick<FrameFiles, 'removeEmptyFolder'>;
    readonly projects: Pick<ProjectRepository, 'list'>;
  },
  project: Project,
  left: readonly string[],
): Promise<void> => {
  const root = project.outputRoot.win;
  const others = deps.projects.list().map((other) => other.outputRoot.win);
  await removeEmptyFolders(deps.files, root, left, others);
  if (rootIsNamedBy(root, project.slug) && !holdsAnyRoot(root, others)) {
    await deps.files.removeEmptyFolder(root, root);
  }
};
