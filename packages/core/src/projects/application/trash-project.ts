import { freeName, uniqueSlug } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { deletingClosed } from './delete-project.ts';
import { namedProjects } from './name-taken.ts';
import { projectNotFound, requireProject } from './require-project.ts';

import type { DeleteProject, DeleteProjectDeps } from './delete-project.ts';
import type { EnsureCollection } from './ensure-collection.ts';
import type { ProjectRepository, WorkspaceRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { Author, FrameId, Project, ProjectId, ProjectUndeleteInput } from '@onart/contracts';

/** What `makeTrashProject` needs: what `makeDeleteProject` stands on, less its file part, plus the frames' trash. */
export interface TrashProjectDeps extends Pick<
  DeleteProjectDeps,
  'projects' | 'bus' | 'busy' | 'quiet' | 'clock'
> {
  /** Tells the anonymous session's project, which has no trash. */
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  /**
   * Trashes every active frame of the closed project at the act's time (the frame actions' `trashProject`), and answers what brings
   * every row of that time back: each card by its main. A failure midway leaves the frames already trashed in the trash.
   */
  trashFrames: (project: Project, act: { at: number; author: Author }) => Promise<FrameId[]>;
}

/**
 * Builds the trash path of `projects.delete` (without `purge`), in `deletingClosed`: it refuses the anonymous session's
 * project (it has no trash), then `trashFrames` sends every active frame to the trash (frames whose file is gone go in their row
 * alone), and `softBury` makes the project a soft tombstone: only the mark and the slug change, its assets, jobs, turns, threads
 * and place stay, since it can come back (`projects.undelete`). An empty project takes the same path. A retry after a failure midway is
 * the same act: it keeps the act's time, so `trashed` names what the first try took too and the toast's undo brings all of it back. That
 * time is kept in memory until the act ends (one number per project that failed), so a restart forgets only the first try's frames: they
 * wait in the trash.
 * @throws {AppError} `NOT_FOUND` for an unknown (or already closing) project, `CONFLICT` (`details.reason: 'busy'`) while a job
 * of the project waits or runs, `anonymous` for the session's project, `in-use` while a job reads one of its frames.
 */
export const makeTrashProject = ({
  workspaces,
  clock,
  trashFrames,
  ...closing
}: TrashProjectDeps): DeleteProject => {
  const unfinished = new Map<ProjectId, number>();
  return (input) =>
    deletingClosed(closing, input.id, {
      refuse: (found) => {
        if (workspaces.findById(found.workspaceId)?.kind === 'anonymous') {
          throw conflictRefusal('anonymous', 'The anonymous session has no trash');
        }
      },
      files: (project) => {
        const at = unfinished.get(project.id) ?? clock.now().getTime();
        unfinished.set(project.id, at);
        return trashFrames(project, { at, author: input.author ?? 'user' });
      },
      rows: (project, trashed) => {
        closing.projects.softBury(project.id, clock.now().toISOString());
        unfinished.delete(project.id);
        return { id: project.id, frames: 0, assets: 0, trashed };
      },
    });
};

/**
 * Builds the `projects.delete` use case over its two paths: `purge` (and `ifEmpty`, the undo of an add) delete for good as
 * `makeDeleteProject` does, anything else goes to the trash as `makeTrashProject` does. When the project was the last of its
 * workspace, `ensureCollection` gives the workspace an empty one at once (a workspace always holds a project). The workspace is read
 * before the delete, since the project is gone after it.
 */
export const makeProjectDelete =
  (
    paths: { purge: DeleteProject; trash: DeleteProject },
    {
      projects,
      ensureCollection,
    }: { projects: Pick<ProjectRepository, 'findById'>; ensureCollection: EnsureCollection },
  ): DeleteProject =>
  async (input) => {
    const workspaceId = projects.findById(input.id)?.workspaceId;
    const deleted =
      input.purge === true || input.ifEmpty === true
        ? await paths.purge(input)
        : await paths.trash(input);
    if (workspaceId !== undefined) {
      await ensureCollection(workspaceId);
    }
    return deleted;
  };

/** What `makeUndeleteProject` needs. */
export interface UndeleteProjectDeps {
  projects: ProjectRepository;
  /** The name rule reads the workspaces (the session's projects do not count). */
  workspaces: Pick<WorkspaceRepository, 'list'>;
  /** Gets `project.created`: for a panel the project is new again. */
  bus: EventBus;
}

/** Answers `projects.undelete`. */
export type UndeleteProject = (input: ProjectUndeleteInput) => Promise<Project>;

/**
 * Builds `projects.undelete`: a soft tombstone becomes a live project again, in the place it had, under the slug it had
 * or the first free `-2`, `-3` … when another project took it since, and under the name it had or, when another project has that
 * name now, the first free `name 2`, `name 3` … (`freeName`, as a gathered workspace's project is named). It never refuses a taken
 * name: the answer is the project, whose `name` tells the caller what it came back as. Its frames are not touched (they are
 * restored by id, `frames.restore`, which finds a live project). `project.created` goes out.
 * @throws {AppError} `NOT_FOUND` for a project that is not a soft tombstone (never deleted, deleted for good, or ended with its
 * last trashed frame).
 */
export const makeUndeleteProject =
  ({ projects, workspaces, bus }: UndeleteProjectDeps): UndeleteProject =>
  (input) =>
    Promise.try(() => {
      const soft = projects.findSoftTombstone(input.id);
      if (soft === undefined) {
        throw projectNotFound(input.id);
      }
      const name = freeName(
        namedProjects({ projects, workspaces }, soft.workspaceId).map((one) => one.name),
        soft.name,
      );
      const taken = new Set(projects.list().map((one) => one.slug));
      projects.unbury(soft.id, uniqueSlug(soft.slug, taken));
      if (name !== soft.name) {
        projects.rename(soft.id, name);
      }
      const restored = requireProject(projects, soft.id);
      bus.publish({ type: 'project.created', data: restored });
      return restored;
    });
