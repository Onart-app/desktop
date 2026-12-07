import { w } from '../../shared/i18n/index.ts';

import type { Project, ProjectEntry, ProjectId } from '@onart/contracts';
import type { IconName } from '../../shared/ui/index.ts';

/** What a project whose folder is gone says: the row's hint, and the first line of its menu. */
export const folderMissing = (): string => w().web.entities.project.folderMissing;

/**
 * The line that says which project a frame lives in, as a tile's hint and the viewer's head say it in «Обране» and a collection's view
 * («Обране» or a collection's view): «Колекція: Банер». The name is read from the projects list (`projects.list`, kept live by its events), never copied; undefined
 * while the list has not answered or the project is not in it.
 */
export function projectLine(
  projects: readonly Pick<Project, 'id' | 'name'>[] | undefined,
  id: ProjectId,
): string | undefined {
  const found = projects?.find((project) => project.id === id);
  return found === undefined ? undefined : w().web.entities.project.line(found.name);
}

/**
 * The icon a collection wears in the panel's rows and the chooser's menu: a lost folder keeps its own, then the open collection (also
 * when pinned) the open folder, a pinned one the folder with a star, any other the plain folder. The icon is never filled by its state.
 */
export function collectionIcon(
  project: Pick<ProjectEntry, 'pinnedAt' | 'folderMissing'>,
  current: boolean,
): IconName {
  if (project.folderMissing === true) {
    return 'project-lost';
  }
  if (current) {
    return 'folder-open';
  }
  return project.pinnedAt === undefined ? 'project' : 'collection-pinned';
}
