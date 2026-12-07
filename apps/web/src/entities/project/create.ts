import { freeName } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { newProjectInput } from './project-input.ts';
import { useProjects } from './queries.ts';
import { useScopeWorkspace } from './scope.ts';

import type { Project, ProjectAddInput, WorkspaceId } from '@onart/contracts';

/**
 * What `projects.add` takes for a project nobody named yet: the first free «Нова колекція» name among the whole studio's projects
 * (names and slugs are unique studio-wide, not per workspace), added to `workspaceId`.
 */
export function freshProjectInput(
  projects: readonly Project[],
  workspaceId: WorkspaceId | null,
): ProjectAddInput {
  const name = freeName(
    projects.map((project) => project.name),
    w().web.entities.project.newCollection,
  );
  return newProjectInput(name, projects, workspaceId);
}

/**
 * Makes a project with no question asked (frames restored from the trash never go nowhere): the first free
 * «Нова колекція» name among the whole studio's projects (names and slugs are unique studio-wide, not per workspace), its folder
 * made by the studio in the workspace's place (`newProjectInput`), `projects.add` into the workspace on screen
 * (or `into`, the workspace a caller chose: the keep dialog of the anonymous session, where the one on screen is
 * the session), then the list refetches. Resolves the project, or `null` when the studio refused (the caller says so). Call it in `setup`.
 */
export function useCreateProject(): (into?: WorkspaceId) => Promise<Project | null> {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const workspaceId = useScopeWorkspace();
  const studio = useProjects();
  return async (into) => {
    const input = freshProjectInput(studio.data.value ?? [], into ?? workspaceId.value);
    try {
      const project = await client.projects.add(input);
      await queryClient.invalidateQueries({ queryKey: orpc.projects.key() });
      return project;
    } catch {
      return null;
    }
  };
}
