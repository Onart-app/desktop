import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { nameTaken } from '../../shared/lib/index.ts';

import type { Project, ProjectId, Workspace, WorkspaceId } from '@onart/contracts';

/**
 * The names a project may not take (the studio's rule, `namedProjects`): every project's of `workspaceId` but `except`'s own, bar those of
 * the anonymous session, whose names are labels inside it. A name is unique inside its workspace, so another workspace's names are free.
 * A workspace list that is not there yet counts every project of the workspace.
 */
export function projectNameTaken(
  projects: readonly Pick<Project, 'id' | 'name' | 'workspaceId'>[] | undefined,
  workspaces: readonly Pick<Workspace, 'id' | 'kind'>[] | undefined,
  workspaceId: WorkspaceId,
  except: ProjectId | null,
): (name: string) => boolean {
  const hidden = new Set(
    (workspaces ?? []).filter((one) => one.kind === 'anonymous').map((one) => one.id),
  );
  return nameTaken(
    (projects ?? [])
      .filter(
        (one) =>
          one.id !== except && one.workspaceId === workspaceId && !hidden.has(one.workspaceId),
      )
      .map((one) => one.name),
  );
}

/**
 * `const takenBy = useProjectNameTaken()` then `takenBy(project)` is the `taken` of that project's name field: it reads the projects and the
 * workspaces the panel already holds (the cache is the owner; this slice may not import the workspace one), when the name is typed.
 * Call it in `setup`.
 */
export function useProjectNameTaken(): (
  project: Pick<Project, 'id' | 'workspaceId'>,
) => (name: string) => boolean {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  return (project) => (name) =>
    projectNameTaken(
      queryClient.getQueryData<Project[]>(orpc.projects.list.key({ type: 'query' })),
      queryClient.getQueryData<Workspace[]>(orpc.workspaces.list.key({ type: 'query' })),
      project.workspaceId,
      project.id,
    )(name);
}
