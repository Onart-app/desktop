import { requireProject } from './require-project.ts';

import type { ProjectRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { Clock } from '../../system/index.ts';
import type { Project, ProjectPinInput } from '@onart/contracts';

/** What `makePinProject` needs. */
export interface PinProjectDeps {
  projects: ProjectRepository;
  clock: Clock;
  /** Gets `project.updated` for every change of the pin. */
  bus: EventBus;
}

/** Answers `projects.pin`. */
export type PinProject = (input: ProjectPinInput) => Promise<Project>;

/**
 * Builds the `projects.pin` use case: pins (`pinnedAt` = now, last among the pinned) or unpins (first under the pinned) a project. The state it already has answers
 * the project and sends nothing; a change stores the pin, re-reads the project and publishes `project.updated`.
 * @throws {AppError} `NOT_FOUND` for an unknown project (a closed one included).
 */
export const makePinProject =
  ({ projects, clock, bus }: PinProjectDeps): PinProject =>
  (input) =>
    Promise.try(() => {
      const project = requireProject(projects, input.id);
      if ((project.pinnedAt !== undefined) === input.pinned) {
        return project;
      }
      projects.pin(project.id, input.pinned ? clock.now().toISOString() : null);
      const next = projects.findById(project.id) ?? project;
      bus.publish({ type: 'project.updated', data: next });
      return next;
    });
