import { isWithinFolder } from '../domain/gallery-paths.ts';
import { requireWorkspace, workspaceNotFound } from './require-workspace.ts';
import { liveProjectsOf, tombstonesOf } from './workspaces.ts';

import type { ProjectActivity, ProjectRepository, WorkspaceRepository } from './ports.ts';
import type {
  BoardNote,
  Project,
  Workspace,
  WorkspaceContents,
  WorkspaceContentsInput,
  WorkspaceId,
} from '@onart/contracts';

/** Answers `workspaces.contents`. */
export type WorkspaceContentsOf = (input: WorkspaceContentsInput) => Promise<WorkspaceContents>;

/** What a delete deals with, as it stood when the call began. */
interface Counts {
  projects: number;
  frames: number;
  trashed: number;
}

/** The total of `count` over `projects`. */
export const sum = (projects: readonly Project[], count: (project: Project) => number): number =>
  projects.reduce((total, project) => total + count(project), 0);

/** How many projects, active frames and trashed frames (the tombstones' too) a workspace holds. */
export const countsOf = (
  {
    projects,
    activity,
  }: {
    projects: ProjectRepository;
    activity: Pick<ProjectActivity, 'activeFrames' | 'trashedFrames'>;
  },
  workspace: Workspace,
  live: readonly Project[],
): Counts => ({
  projects: live.length,
  frames: sum(live, (project) => activity.activeFrames(project.id)),
  trashed:
    sum(live, (project) => activity.trashedFrames(project.id)) +
    tombstonesOf(projects, workspace).reduce((total, tombstone) => total + tombstone.trashed, 0),
});

/** What `makeWorkspaceContents` needs. */
export interface WorkspaceContentsDeps {
  workspaces: WorkspaceRepository;
  projects: ProjectRepository;
  /** The counts of a project's active and trashed frames. */
  activity: Pick<ProjectActivity, 'activeFrames' | 'trashedFrames'>;
  /** How many imported references the project's deletion removes for good (its own files below `<root>\.onart\refs`). */
  refs: (project: Project) => number;
  /** How many saved texts (prompts, negatives, styles) the project owns: its deletion removes them for good. */
  texts: (project: Project) => number;
  /** How many named selections of frames («добірки») the workspace holds: its removal ends them. */
  selections: (workspaceId: WorkspaceId) => number;
  /** The notes its board holds (a note in a project's section names it): its removal ends those still in it. */
  notes: (workspaceId: WorkspaceId) => readonly Pick<BoardNote, 'projectId'>[];
  /** The gallery folder in force, read at each call: a project whose root lies outside it keeps its folder apart. */
  gallery: () => string;
}

/**
 * The board notes of a workspace, and of them those in a live project's section (a project's move takes them along) and those in a
 * section of a project in the trash (the trash's move takes them along): a delete names only the notes it ends.
 */
const notesOf = (
  deps: Pick<WorkspaceContentsDeps, 'projects' | 'notes'>,
  workspace: Workspace,
  live: readonly Project[],
): Pick<WorkspaceContents, 'notes' | 'projectNotes' | 'trashNotes'> => {
  const notes = deps.notes(workspace.id);
  const liveIds = new Set(live.map((project) => project.id));
  const trashIds = new Set(tombstonesOf(deps.projects, workspace).map(({ project }) => project.id));
  const within = (ids: ReadonlySet<string>): number =>
    notes.filter((note) => note.projectId !== undefined && ids.has(note.projectId)).length;
  return { notes: notes.length, projectNotes: within(liveIds), trashNotes: within(trashIds) };
};

/**
 * Builds `workspaces.contents`: what `workspaces.delete` would deal with, counted now. The anonymous session's
 * workspace is not found (an agent never learns of it).
 * @throws {AppError} `NOT_FOUND` for an unknown workspace and for the session's.
 */
export const makeWorkspaceContents =
  (deps: WorkspaceContentsDeps): WorkspaceContentsOf =>
  (input) =>
    Promise.try(() => {
      const workspace = requireWorkspace(deps.workspaces, input.id);
      if (workspace.kind === 'anonymous') {
        throw workspaceNotFound(workspace.id);
      }
      const live = liveProjectsOf(deps.projects, workspace);
      // the references a project sent to the trash still owes: its purge removes them (`endTombstone`)
      const owing = tombstonesOf(deps.projects, workspace).flatMap(
        ({ project }) => deps.projects.findSoftTombstone(project.id) ?? [],
      );
      return {
        ...countsOf(deps, workspace, live),
        refs: sum(live, deps.refs) + sum(owing, deps.refs),
        texts: sum(live, deps.texts) + sum(owing, deps.texts),
        selections: deps.selections(workspace.id),
        ...notesOf(deps, workspace, live),
        outside: live
          .filter((project) => !isWithinFolder(project.outputRoot.win, deps.gallery()))
          .map((project) => ({ name: project.name, outputRoot: project.outputRoot })),
      };
    });
