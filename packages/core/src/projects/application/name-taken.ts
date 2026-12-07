import { sameName } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { anonymousWorkspaceIds } from '../domain/workspace.ts';

import type { ProjectRepository, WorkspaceRepository } from './ports.ts';
import type { Project, WorkspaceId } from '@onart/contracts';

/** What the name rule reads: the projects and the workspaces that tell which of them belong to the anonymous session. */
interface NameWorld {
  projects: Pick<ProjectRepository, 'list'>;
  workspaces: Pick<WorkspaceRepository, 'list'>;
}

/**
 * The projects of one workspace whose names count (the anonymous session's projects count nowhere: their names are labels
 * inside the session, and a refusal that came and went with the session would tell an agent it lives).
 */
export const namedProjects = (world: NameWorld, workspaceId: WorkspaceId): Project[] => {
  const hidden = anonymousWorkspaceIds(world.workspaces.list());
  return world.projects
    .list()
    .filter((project) => project.workspaceId === workspaceId && !hidden.has(project.workspaceId));
};

/**
 * Refuses a project name another project of the same workspace has, in any letter case (a workspace's list shows names only,
 * so two equal rows could not be told apart). A project's folder comes from its slug, never its name, so another workspace's
 * project of the same name shares nothing with it. `except` is the project being renamed, which may keep its own name in
 * another case. The anonymous session's projects are left out (`namedProjects`). Shared by `projects.add` and `projects.rename`
 * (one rule, one message).
 * @throws {AppError} `CONFLICT` (`details.reason: 'name-taken'`) when another project of `workspaceId` holds `name`.
 */
export const assertProjectNameFree = (
  world: NameWorld,
  workspaceId: WorkspaceId,
  name: string,
  except?: Project['id'],
): void => {
  const taken = namedProjects(world, workspaceId).some(
    (other) => other.id !== except && sameName(other.name, name),
  );
  if (taken) {
    throw conflictRefusal('name-taken', `A project named "${name}" already exists here`);
  }
};
