import { AppError } from '@onart/contracts';

import { assertProjectNameFree } from './name-taken.ts';
import { requireProject } from './require-project.ts';

import type { ProjectRepository, WorkspaceRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { Project, ProjectRenameInput } from '@onart/contracts';

/** What `makeRenameProject` needs. */
export interface RenameProjectDeps {
  projects: ProjectRepository;
  /** Tells the anonymous session's projects, which the name rule leaves out. */
  workspaces: Pick<WorkspaceRepository, 'list'>;
  /** Gets `project.updated` for every rename. */
  bus: EventBus;
}

/** Answers `projects.rename`. */
export type RenameProject = (input: ProjectRenameInput) => Promise<Project>;

/**
 * Builds the `projects.rename` use case: changes the name only — the slug (the CLI's handle) and the output folder
 * stay. The name is trimmed. The same name again answers the project and sends nothing; a name another project
 * has, in any letter case, is refused (the panel shows names only, so two equal rows could not be told apart),
 * while the project changing only its own letter case passes. `project.updated` goes out once the name is stored.
 * @throws {AppError} `NOT_FOUND` for an unknown project, `INVALID_INPUT` for an empty name,
 * `CONFLICT` (`details.reason: 'name-taken'`) for a name another project has.
 */
export const makeRenameProject =
  ({ projects, workspaces, bus }: RenameProjectDeps): RenameProject =>
  (input) =>
    Promise.try(() => {
      const project = requireProject(projects, input.id);
      const name = input.name.trim();
      if (name === '') {
        throw new AppError('INVALID_INPUT', 'A project name cannot be empty');
      }
      if (name === project.name) {
        return project;
      }
      assertProjectNameFree({ projects, workspaces }, project.workspaceId, name, project.id);
      projects.rename(project.id, name);
      const next: Project = { ...project, name };
      bus.publish({ type: 'project.updated', data: next });
      return next;
    });
