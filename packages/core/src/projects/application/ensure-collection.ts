import { DEFAULT_PROJECT_NAME, freeName, slugify, uniqueSlug } from '@onart/contracts';

import { namedProjects } from './name-taken.ts';
import { projectsWithTombstones } from './workspace-storage.ts';
import { liveProjectsOf } from './workspaces.ts';

import type { AddProject } from './add-project.ts';
import type { ProjectRepository, WorkspaceRepository } from './ports.ts';
import type { Project, WorkspaceId } from '@onart/contracts';

/** What `makeEnsureCollection` needs. */
export interface EnsureCollectionDeps {
  projects: Pick<ProjectRepository, 'list' | 'listTombstones'>;
  workspaces: Pick<WorkspaceRepository, 'list' | 'findById'>;
  /** The studio's `projects.add`: the new project gets the same folder, name and event as one a caller adds. */
  addProject: AddProject;
}

/** Gives a workspace its empty project when it holds none: the project made, or `undefined` when nothing was needed. */
export type EnsureCollection = (workspaceId: WorkspaceId) => Promise<Project | undefined>;

/**
 * Builds the rule that a normal workspace always holds a project: when it holds none, an empty one named
 * «Колекція» (the first free `Колекція 2` … among the studio's names) joins it through `projects.add`, so generation always has a place for
 * its frames. A workspace that is unknown or the anonymous session's, or one that holds a project already, gets nothing. Nothing
 * of the user's is moved or merged: the project is new. Called by whoever may leave a workspace without a project: `workspaces.add`,
 * `projects.delete` and `workspaces.moveProject` (out of it), and the start step for a studio that has such a workspace today.
 */
export const makeEnsureCollection =
  ({ projects, workspaces, addProject }: EnsureCollectionDeps): EnsureCollection =>
  (workspaceId) =>
    Promise.try(async () => {
      const workspace = workspaces.findById(workspaceId);
      if (workspace?.kind !== 'normal' || liveProjectsOf(projects, workspace).length > 0) {
        return undefined;
      }
      const name = freeName(
        namedProjects({ projects, workspaces }, workspaceId).map((project) => project.name),
        DEFAULT_PROJECT_NAME,
      );
      const slug = uniqueSlug(
        slugify(name),
        new Set(projectsWithTombstones(projects).map((project) => project.slug)),
      );
      return addProject({ slug, name, workspaceId });
    });
