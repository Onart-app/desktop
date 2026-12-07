import { AppError } from '@onart/contracts';

import type { ProjectRepository } from './ports.ts';
import type { Project } from '@onart/contracts';

/** The `NOT_FOUND` for a project id nobody holds (a closed project included), with `details.id` like every `No <thing>`. */
export const projectNotFound = (id: Project['id']): AppError =>
  new AppError('NOT_FOUND', `No project ${id}`, { details: { id } });

/**
 * The project with this id, as every use case that works on one reads it.
 * @throws {AppError} `NOT_FOUND` for an unknown project (a closed one included), with `details.id`.
 */
export const requireProject = (
  projects: Pick<ProjectRepository, 'findById'>,
  id: Project['id'],
): Project => {
  const project = projects.findById(id);
  if (project === undefined) {
    throw projectNotFound(id);
  }
  return project;
};
