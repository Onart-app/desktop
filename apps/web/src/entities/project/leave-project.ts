import type { Project, ProjectId } from '@onart/contracts';

/** What leaving a project that is about to be deleted needs to know about the page. */
export interface LeaveOptions {
  /** The project in the route, if any: leaving it first keeps the gallery off a project that is going. */
  selectedId: () => ProjectId | null;
  /** The projects as listed now: the first other one of the deleted project's workspace is where the page lands. */
  projects: () => readonly Project[];
  /** Go to this project (the page's `select`). */
  onLeave: (id: ProjectId) => void;
}

/**
 * Moves the page off `project` when it is the open one: to the first other project of its workspace, so the gallery is not left on one that is going.
 * Every delete of a project (the projects panel's, the disk section's) calls it before the studio does; with another project open, or no other one in the workspace, nothing moves.
 */
export function leaveProject(options: LeaveOptions, project: Project): void {
  if (options.selectedId() !== project.id) {
    return;
  }
  const other = options
    .projects()
    .find((one) => one.id !== project.id && one.workspaceId === project.workspaceId);
  if (other !== undefined) {
    options.onLeave(other.id);
  }
}
