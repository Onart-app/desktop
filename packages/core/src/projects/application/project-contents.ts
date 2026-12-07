import { requireProject } from './require-project.ts';

import type { ProjectActivity, ProjectRepository } from './ports.ts';
import type { Project, ProjectContents, ProjectId } from '@onart/contracts';

/** Answers `projects.contents`. */
export type ProjectContentsOf = (input: { id: ProjectId }) => Promise<ProjectContents>;

/** What `makeProjectContents` needs. */
export interface ProjectContentsDeps {
  projects: ProjectRepository;
  /** The count of a project's active frames. */
  activity: Pick<ProjectActivity, 'activeFrames'>;
  /** How many imported references the project's deletion removes for good (its own files below `<root>\.onart\refs`). */
  refs: (project: Project) => number;
  /** How many saved texts (prompts, negatives, styles) the project owns: its deletion removes them for good. */
  texts: (project: Project) => number;
}

/**
 * Builds `projects.contents`: what a delete for good of one project takes, counted now (its active frames, its references and its saved
 * texts; the trashed frames stay in the trash), so the question and an agent read the same.
 * @throws {AppError} `NOT_FOUND` for an unknown project.
 */
export const makeProjectContents =
  (deps: ProjectContentsDeps): ProjectContentsOf =>
  (input) =>
    Promise.try(() => {
      const project = requireProject(deps.projects, input.id);
      return {
        frames: deps.activity.activeFrames(project.id),
        refs: deps.refs(project),
        texts: deps.texts(project),
      };
    });
