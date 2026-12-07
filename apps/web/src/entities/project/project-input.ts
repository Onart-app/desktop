import { slugify, uniqueSlug } from '@onart/contracts';

import type { Project, ProjectAddInput, WorkspaceId } from '@onart/contracts';

/**
 * What `projects.add` needs for a project the user only named: a free slug from the name. It carries no folder:
 * the studio makes it in the workspace's place, so a project can be made even with no project at all
 * `workspaceId` is the workspace on screen: the project is added to it; absent or null, the studio
 * puts it in the first workspace.
 */
export function newProjectInput(
  name: string,
  projects: readonly Project[],
  workspaceId?: WorkspaceId | null,
): ProjectAddInput {
  const taken = new Set(projects.map((project) => project.slug));
  const slug = uniqueSlug(slugify(name), taken);
  return {
    slug,
    name,
    ...(workspaceId === undefined || workspaceId === null ? {} : { workspaceId }),
  };
}
