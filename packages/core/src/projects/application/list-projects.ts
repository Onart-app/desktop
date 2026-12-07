import { orderProjects } from '../domain/project-order.ts';
import { anonymousWorkspaceIds } from '../domain/workspace.ts';

import { isFolderChecked } from './folder-check.ts';

import type { FolderCheck } from './folder-check.ts';
import type { ProjectActivity, ProjectRepository, WorkspaceRepository } from './ports.ts';
import type { ProjectEntry, ProjectId } from '@onart/contracts';

/** What `makeListProjects` needs. */
export interface ListProjectsDeps {
  projects: ProjectRepository;
  activity: ProjectActivity;
  workspaces: Pick<WorkspaceRepository, 'list'>;
  /** Tells which output folders are gone; absent: no project is marked. */
  folders?: FolderCheck | undefined;
}

/**
 * Answers `projects.list` and `onart project list`; `normalOnly` leaves out the projects of the anonymous session; `recheck` is a
 * project whose folder the disk is asked about again before the list is marked (a project being opened).
 */
export type ListProjects = (filter?: {
  normalOnly?: boolean;
  recheck?: ProjectId | undefined;
}) => Promise<ProjectEntry[]>;

/**
 * Builds the `projects.list` use case: every open project in the user's own order (`orderProjects`), each with its
 * activity time (`max(createdAt, newest turn)`) and its count of frames in the default view, every active frame (0 when it
 * has none). The projects of an anonymous workspace are listed only to a caller that does not ask for `normalOnly`.
 * A project that holds frames and whose output folder is gone is marked `folderMissing`: a project with no frame has
 * no folder yet (it is made with the first file), and the anonymous session's files are not in a folder at all, so neither is checked.
 */
export const makeListProjects =
  ({ projects, activity, workspaces, folders }: ListProjectsDeps): ListProjects =>
  async (filter) => {
    const seen = activity.read();
    const anonymous = anonymousWorkspaceIds(workspaces.list());
    const hidden = filter?.normalOnly === true ? anonymous : new Set();
    const listed = projects
      .list()
      .filter((project) => !hidden.has(project.workspaceId))
      .map((project) => {
        const known = seen.get(project.id);
        const newest = known?.activeAt;
        return {
          ...project,
          activeAt: newest !== undefined && newest > project.createdAt ? newest : project.createdAt,
          frames: known?.frames ?? 0,
        };
      });
    const checked = listed.filter((project) =>
      isFolderChecked(project.frames, anonymous.has(project.workspaceId)),
    );
    const reopened = checked.find((project) => project.id === filter?.recheck);
    if (folders !== undefined && reopened !== undefined) {
      await folders([reopened.outputRoot.win], { again: true });
    }
    const gone =
      folders === undefined
        ? new Set<string>()
        : await folders(checked.map((project) => project.outputRoot.win));
    return orderProjects(
      listed.map((project) =>
        gone.has(project.outputRoot.win) ? { ...project, folderMissing: true as const } : project,
      ),
      projects.positions(),
    );
  };
