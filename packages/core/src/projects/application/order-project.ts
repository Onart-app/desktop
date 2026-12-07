import { anchorOf, AppError, placementOf } from '@onart/contracts';

import { placeBlock } from '../../system/index.ts';
import { requireProject } from './require-project.ts';

import type { ProjectRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { Clock, Placed } from '../../system/index.ts';
import type { Project, ProjectId, ProjectOrderInput } from '@onart/contracts';

/** What `makeOrderProject` needs. */
export interface OrderProjectDeps {
  projects: ProjectRepository;
  clock: Clock;
  /** Gets `project.updated` when a project changed places or sections. */
  bus: EventBus;
}

/** Answers `projects.order`. */
export type OrderProject = (input: ProjectOrderInput) => Promise<Project>;

/**
 * The projects of one section (pinned or not) of a workspace with their places, higher first. The sections sort apart, so
 * a place only has to rank within its own: a project already first of its section is in place whatever the other holds.
 */
const rowsOf = (
  projects: ProjectRepository,
  workspaceId: Project['workspaceId'],
  pinned: boolean,
): Placed<ProjectId>[] => {
  const positions = projects.positions();
  return projects
    .list()
    .filter(
      (project) =>
        project.workspaceId === workspaceId && (project.pinnedAt !== undefined) === pinned,
    )
    .map((project) => ({ id: project.id, position: positions.get(project.id) ?? 0 }))
    .toSorted((a, b) => b.position - a.position);
};

/**
 * An anchor must be another project of the same workspace and of the section the project ends in.
 * @throws {AppError} `NOT_FOUND` for an unknown anchor, `INVALID_INPUT` for the project itself, another workspace or the
 * other section.
 */
const assertAnchor = (
  projects: ProjectRepository,
  project: Project,
  input: ProjectOrderInput,
): void => {
  const id = anchorOf(placementOf(input));
  if (id === undefined) {
    return;
  }
  const anchor = requireProject(projects, id);
  if (
    anchor.id === project.id ||
    anchor.workspaceId !== project.workspaceId ||
    (anchor.pinnedAt !== undefined) !== input.pinned
  ) {
    throw new AppError(
      'INVALID_INPUT',
      `Project ${anchor.id} is not a place for ${project.id}: it must be another project of the same workspace and section`,
      { details: { id: anchor.id } },
    );
  }
};

/**
 * Builds `projects.order`: puts a project first or last, or before / after another project of
 * its section (`placeBlock` over that section's projects only), and pins or unpins it when `pinned` differs from its state (the pin takes the last place
 * and the unpin the first, then the placement writes the one asked for). Everything is checked before the first write and
 * runs without an `await`, so nothing takes a position in between. A project already where it was asked to be answers
 * itself and sends nothing; a change publishes `project.updated`.
 * @throws {AppError} `NOT_FOUND` for an unknown project or anchor; `INVALID_INPUT` for an anchor that is the project itself,
 * of another workspace or of the other section.
 */
export const makeOrderProject =
  ({ projects, clock, bus }: OrderProjectDeps): OrderProject =>
  (input) =>
    Promise.try(() => {
      const project = requireProject(projects, input.id);
      assertAnchor(projects, project, input);
      const repinned = (project.pinnedAt !== undefined) !== input.pinned;
      if (repinned) {
        projects.pin(project.id, input.pinned ? clock.now().toISOString() : null);
      }
      const writes = placeBlock(
        rowsOf(projects, project.workspaceId, input.pinned),
        [project.id],
        placementOf(input),
      );
      projects.setPositions(writes);
      if (!repinned && writes.length === 0) {
        return project;
      }
      const next = projects.findById(project.id) ?? project;
      bus.publish({ type: 'project.updated', data: next });
      return next;
    });
