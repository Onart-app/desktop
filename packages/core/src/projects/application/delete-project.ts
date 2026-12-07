import { conflictRefusal } from '../../system/index.ts';
import { requireProject } from './require-project.ts';

import type { ProjectRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { Clock } from '../../system/index.ts';
import type {
  AppError,
  Project,
  ProjectDeleted,
  ProjectDeleteInput,
  ProjectId,
} from '@onart/contracts';

/** What `makeDeleteProject` needs. */
export interface DeleteProjectDeps {
  projects: ProjectRepository;
  /** Gets `project.deleted` once the project is gone. */
  bus: EventBus;
  /** A job of the project is queued, waiting for the GPU, starting or running. */
  busy: (projectId: ProjectId) => boolean;
  /** The project holds something of the user's: a frame, active or trashed, a reference or a saved text (`ifEmpty` refuses it). */
  holds: (projectId: ProjectId) => boolean;
  /**
   * Runs `work` while no import or upload writes into the project (the import lock), so none lands in a closed
   * project; `work` is synchronous: the check and the close cannot be interleaved.
   */
  quiet: <T>(projectId: ProjectId, work: () => T) => Promise<T>;
  /** Stamps a tombstone's `deleted_at`. */
  clock: Clock;
  /**
   * Deletes every file of the project its rows name but its trashed frames' (frames' `purgeProject`), then the folders left
   * empty; `kept` counts the trashed frames it left for the tombstone.
   */
  removeFiles: (project: Project) => Promise<{ frames: number; assets: number; kept: number }>;
  /**
   * Frees the notes standing in the project's section onto the board, at the place they stand now: a deletion for good takes
   * the section with it, never his text. Absent where no board is kept.
   */
  releaseBoardNotes?: (project: Project) => void;
}

/** Answers `projects.delete`. */
export type DeleteProject = (input: ProjectDeleteInput) => Promise<ProjectDeleted>;

const busyRefusal = (project: Project): AppError =>
  conflictRefusal('busy', `A job of "${project.name}" is waiting or running`);

/** What a deletion of a project does of its own inside {@link deletingClosed}. */
export interface DeletionSteps<T> {
  /** Refuses the project under `quiet`, after the busy check: throws to keep it as it is. */
  refuse: (project: Project) => void;
  /** The frames' and files' part, on the closed project. */
  files: (project: Project) => Promise<T>;
  /** The rows' part, after the busy re-check: answers what `project.deleted` says. */
  rows: (project: Project, done: T) => ProjectDeleted;
}

/**
 * What every deletion of a project stands in. Under `quiet` it looks the project up, refuses a busy one and what `refuse` refuses, and
 * closes it (from then on `list`, `findById` and `findBySlug` do not see it, so every writer answers `NOT_FOUND`). Then `files`; a busy
 * re-check follows (a submit that read the project before the close may have inserted jobs since), then `rows`. Any failure reopens the
 * project with what is left and is passed on. Last, `project.deleted` goes out.
 * @throws {AppError} `NOT_FOUND` for an unknown (or already closing) project, `CONFLICT` (`details.reason: 'busy'`) while a job of the
 * project waits or runs, and whatever a step throws.
 */
export const deletingClosed = async <T>(
  { projects, bus, busy, quiet }: Pick<DeleteProjectDeps, 'projects' | 'bus' | 'busy' | 'quiet'>,
  id: ProjectId,
  steps: DeletionSteps<T>,
): Promise<ProjectDeleted> => {
  const project = await quiet(id, () => {
    const found = requireProject(projects, id);
    if (busy(found.id)) {
      throw busyRefusal(found);
    }
    steps.refuse(found);
    projects.close(found.id);
    return found;
  });
  let deleted: ProjectDeleted;
  try {
    const done = await steps.files(project);
    if (busy(project.id)) {
      throw busyRefusal(project);
    }
    deleted = steps.rows(project, done);
  } catch (error) {
    projects.reopen(project.id);
    throw error;
  }
  bus.publish({ type: 'project.deleted', workspaceId: project.workspaceId, data: deleted });
  return deleted;
};

/**
 * Builds the `projects.delete` use case for good, in {@link deletingClosed}: `removeFiles` deletes the project's files, then
 * `projects.remove` drops every row of it, or `projects.bury` makes it a tombstone when `removeFiles` kept trashed frames for it (
 * they stay in the trash, restored elsewhere or purged). The sandbox is a project like any other.
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` `busy` as {@link deletingClosed}, `CONFLICT` (`not-empty`) with `ifEmpty` while it holds
 * something (checked under `quiet`, so no import lands between the check and the close).
 */
export const makeDeleteProject =
  (deps: DeleteProjectDeps): DeleteProject =>
  (input) =>
    deletingClosed(deps, input.id, {
      refuse: (found) => {
        if (input.ifEmpty === true && deps.holds(found.id)) {
          throw conflictRefusal(
            'not-empty',
            `"${found.name}" holds frames, references or saved texts`,
          );
        }
        // while the project is still open, so the layout the notes' places come from still has its section
        deps.releaseBoardNotes?.(found);
      },
      files: deps.removeFiles,
      rows: (project, { kept, ...counts }) => {
        if (kept > 0) {
          deps.projects.bury(project.id, deps.clock.now().toISOString());
        } else {
          deps.projects.remove(project.id);
        }
        return { id: project.id, ...counts };
      },
    });
