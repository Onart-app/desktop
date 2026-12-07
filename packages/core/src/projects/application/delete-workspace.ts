import { AppError, freeName, MAX_FRAMES_PER_CALL, slugify, uniqueSlug } from '@onart/contracts';

import { makeSerialLane } from '../../processes/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { namedProjects } from './name-taken.ts';
import { requireWorkspace, workspaceNotFound } from './require-workspace.ts';
import { countsOf, sum } from './workspace-contents.ts';
import { liveProjectsOf, refuseUndeletable, tombstonesOf } from './workspaces.ts';

import type { EventBus } from '../../events/index.ts';
import type { AddProject } from './add-project.ts';
import type { DeleteProject, DeleteProjectDeps } from './delete-project.ts';
import type { ProjectActivity, ProjectRepository, WorkspaceRepository } from './ports.ts';
import type { MoveProject, RemoveWorkspace } from './workspaces.ts';
import type {
  BoardNote,
  Frame,
  FrameId,
  Project,
  ProjectId,
  Workspace,
  WorkspaceDeleted,
  WorkspaceDeleteFate,
  WorkspaceDeleteInput,
  WorkspaceId,
} from '@onart/contracts';

/** Answers `workspaces.delete`. */
export type DeleteWorkspace = (input: WorkspaceDeleteInput) => Promise<WorkspaceDeleted>;

/** The `move` fate of a delete. */
type MoveFate = Extract<WorkspaceDeleteFate, { kind: 'move' }>;

/**
 * The frames' parts a workspace delete calls. `projects` never imports `frames`, so they come in as functions (as the
 * anonymous session's `deleteProject`); each takes the locks of its own path, and none is called under a lock of ours.
 */
export interface WorkspaceFrames {
  /** The ids of the project's frames with this status, first place first; a live project's or a tombstone's. */
  idsOf: (projectId: ProjectId, status: Frame['status']) => FrameId[];
  /** The frames among `ids` that a queued, waiting or running job reads. */
  inUse: (ids: readonly FrameId[]) => FrameId[];
  /** `frames.purge` of trashed frames; the purge ends each tombstone it empties. */
  purge: (ids: FrameId[]) => Promise<unknown>;
  /**
   * `frames.move` of the user's active frames into a project; a frame whose image file is gone moves in its row alone. Answers
   * the paths the moved frames' files lay at before (their folders are what the move leaves behind, see `clearFolders`).
   */
  move: (input: { ids: FrameId[]; projectId: ProjectId }) => Promise<string[]>;
  /**
   * Removes the folders the `left` files lay in once they are empty (and the project's refs folder and `_trash`), each proven below
   * the project's root, never recursively: a folder that still holds anything stays. The root goes with the project's deletion.
   */
  clearFolders: (project: Project, left: readonly string[]) => Promise<void>;
  /** Moves a project's imported references into another project, under the target's import lock and the frame lock. */
  moveAssets: (from: Project, to: Project) => Promise<unknown>;
  /** How many imported references a project's deletion removes (its own files below `<root>\.onart\refs`). */
  refs: (project: Project) => number;
  /** How many saved texts (prompts, negatives, styles) the project owns: its deletion removes them for good. */
  texts: (project: Project) => number;
  /** Gives a project's saved texts to another; a text the target already holds goes (it is the same text). */
  moveTexts: (from: Project, to: Project) => void;
  /** The project's root folder is not there (a disk unplugged) while its rows name files under it. */
  filesOutOfReach: (project: Project) => Promise<boolean>;
}

/** What `makeDeleteWorkspace` needs. */
export interface DeleteWorkspaceDeps {
  workspaces: WorkspaceRepository;
  projects: ProjectRepository;
  activity: Pick<ProjectActivity, 'activeFrames' | 'trashedFrames'>;
  /** Gets `workspace.changed` once the tombstones have moved. */
  bus: EventBus;
  /** A job of the project is queued, waiting for the GPU, starting or running. */
  busy: (projectId: ProjectId) => boolean;
  /** What `projects.delete` asks with `ifEmpty`: the project holds something of the user's. The one answer, so a workspace's empty projects are the ones that delete would take. */
  holds: DeleteProjectDeps['holds'];
  frames: WorkspaceFrames;
  /** `projects.delete`: its active frames' files, references and empty folders go; trashed frames keep a tombstone. */
  deleteProject: DeleteProject;
  /**
   * `projects.delete` of a project whose frames moved out: it refuses `busy` when it finds an active frame again (one restored
   * in place meanwhile, which holds the frame lock only), so that frame is never purged.
   */
  deleteEmptiedProject: DeleteProject;
  /** `workspaces.moveProject`, with its rule and its events. */
  moveProject: MoveProject;
  /** `projects.add`: the project that gathers every frame. */
  addProject: AddProject;
  /** The removal of the emptied workspace (the last step). */
  remove: RemoveWorkspace;
  /** How many «добірки» the workspace holds (`workspaces.contents` reads the same): its removal ends them. */
  selections: (workspaceId: WorkspaceId) => number;
  /** The notes of its board (`workspaces.contents` reads the same): its removal ends them. */
  notes: (workspaceId: WorkspaceId) => readonly Pick<BoardNote, 'projectId'>[];
}

/**
 * Refuses a purge, or a delete into one project, while a job of a project waits or runs, and the second while a job reads
 * a frame that would move (`keep: 'projects'` moves rows only, as `moveProject` does, so jobs run on).
 * @throws {AppError} `CONFLICT` (`busy`, `details.projects` the slugs).
 */
const refuseBusy = (
  { busy, frames }: Pick<DeleteWorkspaceDeps, 'busy' | 'frames'>,
  workspace: Workspace,
  live: readonly Project[],
  frameInUse: boolean,
): void => {
  const stalled = live.filter(
    (project) =>
      busy(project.id) ||
      (frameInUse && frames.inUse(frames.idsOf(project.id, 'active')).length > 0),
  );
  if (stalled.length > 0) {
    throw conflictRefusal('busy', `A job of "${workspace.name}" is waiting or running`, {
      projects: stalled.map((project) => project.slug),
    });
  }
};

/**
 * Refuses a delete that purges the trash while a queued, waiting or running job reads a trashed frame of the workspace, a live
 * project's or a tombstone's (a draft keeps one as a reference): the purge of that frame would refuse after the projects have gone.
 * @throws {AppError} `CONFLICT` (`in-use`, `details.ids` the frames), before anything changes.
 */
const refuseTrashRead = (
  { projects, frames }: Pick<DeleteWorkspaceDeps, 'projects' | 'frames'>,
  workspace: Workspace,
  live: readonly Project[],
): void => {
  const owners = [...live, ...tombstonesOf(projects, workspace).map(({ project }) => project)];
  const read = frames.inUse(owners.flatMap((project) => frames.idsOf(project.id, 'trashed')));
  if (read.length > 0) {
    throw conflictRefusal(
      'in-use',
      `${String(read.length)} trashed frame(s) of "${workspace.name}" are read by a job that has not finished`,
      { ids: read },
    );
  }
};

/**
 * The workspace a move goes into, and the project of a delete into one project that an earlier call made.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace and for the session's, `INVALID_INPUT` for the workspace itself or
 * a `project` that is not a live project of `into`.
 */
const checkMove = (
  { workspaces, projects }: Pick<DeleteWorkspaceDeps, 'workspaces' | 'projects'>,
  workspace: Workspace,
  fate: MoveFate,
): { into: Workspace; chosen: Project | undefined } => {
  const into = requireWorkspace(workspaces, fate.into);
  if (into.kind === 'anonymous') {
    throw workspaceNotFound(into.id);
  }
  if (into.id === workspace.id) {
    throw new AppError('INVALID_INPUT', 'A workspace cannot move into itself', {
      details: { into: into.id },
    });
  }
  const chosen = fate.project === undefined ? undefined : projects.findById(fate.project);
  if (fate.project !== undefined && chosen?.workspaceId !== into.id) {
    throw new AppError('INVALID_INPUT', `${fate.project} is not a project of "${into.name}"`, {
      details: { reason: 'not-in-target', project: fate.project },
    });
  }
  return { into, chosen };
};

/** Runs `each` over `ids` a chunk at a time (`MAX_FRAMES_PER_CALL`, what one call of the frame actions takes). */
const inChunks = async (
  ids: readonly FrameId[],
  each: (chunk: FrameId[]) => Promise<unknown>,
): Promise<void> => {
  for (let at = 0; at < ids.length; at += MAX_FRAMES_PER_CALL) {
    await each(ids.slice(at, at + MAX_FRAMES_PER_CALL));
  }
};

/**
 * Purges every trashed frame of `projects` (live ones and tombstones), a chunk at a time, reading the list again before each: the
 * main of a card takes the rows trashed with it, and when those are a tombstone's last the tombstone ends with the rows named next.
 */
const purgeTrash = async (
  { frames }: Pick<DeleteWorkspaceDeps, 'frames'>,
  projects: readonly Project[],
): Promise<void> => {
  for (const project of projects) {
    for (;;) {
      const ids = frames.idsOf(project.id, 'trashed');
      if (ids.length === 0) {
        break;
      }
      await frames.purge(ids.slice(0, MAX_FRAMES_PER_CALL));
    }
  }
};

/** The trashed frames of the workspace's deleted projects move to `into`'s trash: their tombstones change workspace. */
const moveTrash = (
  { projects, bus }: Pick<DeleteWorkspaceDeps, 'projects' | 'bus'>,
  workspace: Workspace,
  into: Workspace,
): void => {
  if (projects.moveTombstones(workspace.id, into.id) > 0) {
    bus.publish({ type: 'workspace.changed', data: { id: into.id } });
  }
};

/** Purges the trash of the workspace's tombstones, or moves it with them to `into`. */
const settleTombstones = async (
  deps: DeleteWorkspaceDeps,
  workspace: Workspace,
  into: Workspace,
  keepTrash: boolean,
): Promise<void> => {
  if (keepTrash) {
    moveTrash(deps, workspace, into);
  } else {
    await purgeTrash(
      deps,
      tombstonesOf(deps.projects, workspace).map(({ project }) => project),
    );
  }
};

/**
 * A new project named after the workspace (the first free name studio-wide), in `into`, whose folder `projects.add` makes in `into`'s place.
 * @throws {AppError} what `projects.add` refuses.
 */
const makeGatherer = (
  deps: DeleteWorkspaceDeps,
  workspace: Workspace,
  into: Workspace,
): Promise<Project> => {
  const name = freeName(
    namedProjects(deps, into.id).map((project) => project.name),
    workspace.name,
  );
  const slug = uniqueSlug(
    slugify(name),
    new Set(deps.projects.list().map((project) => project.slug)),
  );
  return deps.addProject({
    slug,
    name,
    workspaceId: into.id,
  });
};

/**
 * Refuses a delete into one project while a project's root folder is gone though its rows name files under it: nothing
 * could move, and a project made for them would stay empty.
 * @throws {AppError} `CONFLICT` (`root-missing`, `details.projects` the slugs).
 */
const refuseMissingRoots = async (
  deps: DeleteWorkspaceDeps,
  workspace: Workspace,
  live: readonly Project[],
): Promise<void> => {
  const lost: Project[] = [];
  for (const project of live) {
    if (await deps.frames.filesOutOfReach(project)) {
      lost.push(project);
    }
  }
  if (lost.length > 0) {
    throw conflictRefusal(
      'root-missing',
      `The folder of ${lost.map((project) => `"${project.slug}"`).join(', ')} in "${workspace.name}" is not there (a disk unplugged?), so its files cannot move`,
      { projects: lost.map((project) => project.slug) },
    );
  }
};

/** How many frames, references and saved texts the live projects would carry into one project. */
const toGather = (deps: DeleteWorkspaceDeps, live: readonly Project[]): number =>
  sum(
    live,
    (project) =>
      deps.frames.idsOf(project.id, 'active').length +
      deps.frames.refs(project) +
      deps.frames.texts(project),
  );

/**
 * Moves every active frame of `from` into `into`, a chunk at a time, reading the list again until none is left. The last
 * places go first: a moved frame takes the first place of its project, so the user's order survives across the chunks.
 * Answers the paths the frames' files lay at before.
 */
const moveFramesOut = async (
  { frames }: Pick<DeleteWorkspaceDeps, 'frames'>,
  from: Project,
  into: Project,
): Promise<string[]> => {
  const left: string[] = [];
  for (;;) {
    const ids = frames.idsOf(from.id, 'active');
    if (ids.length === 0) {
      return left;
    }
    await inChunks(ids.toReversed(), async (chunk) => {
      left.push(...(await frames.move({ ids: chunk, projectId: into.id })));
    });
  }
};

/** The error with the project a failed delete into one project made, so the retry can fill it (`fate.project`). */
const carrying = (error: unknown, project: ProjectId): AppError =>
  error instanceof AppError
    ? new AppError(error.code, error.message, {
        details: { ...error.details, project },
        cause: error,
      })
    : new AppError('INTERNAL', 'Deleting the workspace failed midway', {
        details: { project },
        cause: error,
      });

/**
 * Runs `each` over the projects the call began with, passing by one that has left the workspace meanwhile: a project the user
 * or an agent moved elsewhere (`moveProject` holds no lock of ours) is no longer this delete's to purge, move or empty.
 */
const forEachStillIn = async (
  { projects }: Pick<DeleteWorkspaceDeps, 'projects'>,
  workspace: Workspace,
  live: readonly Project[],
  each: (project: Project) => Promise<unknown>,
): Promise<void> => {
  for (const project of live) {
    if (projects.findById(project.id)?.workspaceId === workspace.id) {
      await each(project);
    }
  }
};

/** Purge: each project as `projects.delete` deletes it, then the trash its tombstones kept. */
const purgeAll = async (
  deps: DeleteWorkspaceDeps,
  workspace: Workspace,
  live: readonly Project[],
): Promise<void> => {
  await forEachStillIn(deps, workspace, live, (project) => deps.deleteProject({ id: project.id }));
  await purgeTrash(
    deps,
    tombstonesOf(deps.projects, workspace).map(({ project }) => project),
  );
};

/** `live`, the last place of the user's order first: a moved project takes the first place, so they keep their order in `into`. */
const lastPlaceFirst = (
  projects: Pick<ProjectRepository, 'positions'>,
  live: readonly Project[],
): Project[] => {
  const places = projects.positions();
  return live.toSorted((a, b) => (places.get(a.id) ?? 0) - (places.get(b.id) ?? 0));
};

/** Move, keeping the projects: the trash first when it is not kept, then every project through `moveProject`. */
const moveProjects = async (
  deps: DeleteWorkspaceDeps,
  workspace: Workspace,
  live: readonly Project[],
  { into, trash }: { into: Workspace; trash: boolean },
): Promise<void> => {
  if (!trash) {
    await forEachStillIn(deps, workspace, live, (project) => purgeTrash(deps, [project]));
    await purgeTrash(
      deps,
      tombstonesOf(deps.projects, workspace).map(({ project }) => project),
    );
  }
  await forEachStillIn(deps, workspace, lastPlaceFirst(deps.projects, live), (project) =>
    deps.moveProject({ projectId: project.id, workspaceId: into.id }),
  );
  if (trash) {
    moveTrash(deps, workspace, into);
  }
};

/**
 * Move into one project: every active frame, reference and saved text of each live project goes into `target`, the folders they leave empty
 * go, then the emptied project is deleted (its trashed frames stay in a tombstone, its root goes when the studio made it and it is
 * empty), then the tombstones' trash moves or is purged.
 */
const gatherInto = async (
  deps: DeleteWorkspaceDeps,
  workspace: Workspace,
  live: readonly Project[],
  { target, into, trash }: { target: Project | undefined; into: Workspace; trash: boolean },
): Promise<void> => {
  await forEachStillIn(deps, workspace, live, async (project) => {
    if (target !== undefined) {
      if (!trash) {
        // first: a version trashed alone follows its card into the target's trash, out of the tombstone this trash goes with
        await purgeTrash(deps, [project]);
      }
      const left = await moveFramesOut(deps, project, target);
      await deps.frames.moveAssets(project, target);
      deps.frames.moveTexts(project, target);
      await deps.frames.clearFolders(project, left);
    }
    await deps.deleteEmptiedProject({ id: project.id });
  });
  await settleTombstones(deps, workspace, into, trash);
};

/** How a delete ended: the fate it met, and for a delete into one project the project that took the frames. */
type Outcome = Pick<WorkspaceDeleted, 'fate' | 'project'>;

/**
 * Move into one project, the whole way: the project (the one the call names, else a new one), every frame, reference and saved text into it,
 * the removal. With no frame, reference or saved text to move (only empty projects, or trash) none is made: such a workspace leaves
 * no empty project in `into`, and its empty projects simply go.
 * @throws {AppError} `CONFLICT` `root-missing` before the first write; whatever a step refuses; once a project exists the
 * error carries it (`details.project`).
 */
const gatherAll = async (
  deps: DeleteWorkspaceDeps,
  workspace: Workspace,
  live: readonly Project[],
  { chosen, into, trash }: { chosen: Project | undefined; into: Workspace; trash: boolean },
): Promise<Outcome> => {
  await refuseMissingRoots(deps, workspace, live);
  if (chosen === undefined && toGather(deps, live) === 0) {
    await gatherInto(deps, workspace, live, { target: undefined, into, trash });
    await deps.remove({ id: workspace.id });
    return { fate: 'one' };
  }
  const target = chosen ?? (await makeGatherer(deps, workspace, into));
  try {
    await gatherInto(deps, workspace, live, { target, into, trash });
    await deps.remove({ id: workspace.id });
  } catch (error) {
    throw carrying(error, target.id);
  }
  return { fate: 'one', project: target.id };
};

/**
 * Makes every refusal a fate is subject to, before anything changes, and returns the way to carry it out (each way ends
 * with the removal of the workspace): the targets of a move, a job that waits or runs in a project a purge or a delete into
 * one project would empty, a frame a job reads that the latter would move, and a trashed frame a job reads when the trash is
 * purged.
 */
const planFor = (
  deps: DeleteWorkspaceDeps,
  workspace: Workspace,
  live: readonly Project[],
  fate: WorkspaceDeleteFate,
): (() => Promise<Outcome>) => {
  if (fate.kind === 'purge') {
    refuseBusy(deps, workspace, live, false);
    refuseTrashRead(deps, workspace, live);
    return async () => {
      await purgeAll(deps, workspace, live);
      await deps.remove({ id: workspace.id });
      return { fate: 'purge' };
    };
  }
  const { into, chosen } = checkMove(deps, workspace, fate);
  const { trash } = fate;
  if (!trash) {
    refuseTrashRead(deps, workspace, live);
  }
  if (fate.keep === 'projects') {
    return async () => {
      await moveProjects(deps, workspace, live, { into, trash });
      await deps.remove({ id: workspace.id });
      return { fate: 'projects' };
    };
  }
  refuseBusy(deps, workspace, live, true);
  return () => gatherAll(deps, workspace, live, { chosen, into, trash });
};

/**
 * The end of a delete that asks for no fate: when every live project of the workspace holds nothing (the empty project every
 * workspace keeps is one), they go, so the workspace is empty for `remove`. A project that holds anything keeps them all.
 * A workspace that still holds «добірки» or board notes is no empty one: a delete with no fate would end them unnamed, so it is
 * refused before anything goes.
 * @throws {AppError} `CONFLICT` (`not-empty`, `details.selections` and `details.notes` the counts).
 */
const clearEmptyProjects = async (
  deps: DeleteWorkspaceDeps,
  workspace: Workspace,
  live: readonly Project[],
): Promise<void> => {
  if (live.some((project) => deps.holds(project.id))) {
    return;
  }
  const selections = deps.selections(workspace.id);
  const notes = deps.notes(workspace.id).length;
  if (selections > 0 || notes > 0) {
    throw conflictRefusal(
      'not-empty',
      `"${workspace.name}" still holds ${String(selections)} selection(s) and ${String(notes)} board note(s): name a fate`,
      { projects: [], selections, notes },
    );
  }
  for (const project of live) {
    await deps.deleteProject({ id: project.id, ifEmpty: true });
  }
};

/**
 * Builds `workspaces.delete`: a normal workspace with what it holds. Without a `fate` only an empty workspace goes (one whose
 * projects all hold nothing counts as empty).
 * `purge` deletes its projects (as `projects.delete`), their frames and the trash for good. `move` takes it into another
 * workspace: `keep: 'projects'` moves each project's row (`moveProject`, the files stay), `keep: 'one'` makes a project named
 * after the workspace in `into` (or fills the one `fate.project` names) and moves every frame, reference and saved text into it
 * (`frames.move`, the files go to its folder; a text the target already holds is the same text and is dropped); the trashed frames follow `into`'s trash (`trash`) or are purged. Every step
 * ends whole and the last removes the workspace, so a failure midway leaves what was done done, the workspace in place, and a
 * second call with the same fate finishes; a failed `one` carries `details.project`. The use case holds no lock of a path: each
 * step takes the locks of its own (the server wraps the call in the gallery-move guard). Its own lane runs one delete at a time,
 * so a call that came meanwhile meets what the first left (a double submit makes no second project).
 * @throws {AppError} `NOT_FOUND` for an unknown workspace or `into` (the session's too); `CONFLICT` `anonymous`, `last` or
 * `busy` or `root-missing` (`details.projects`: a project's folder is gone while rows name files in it, for `keep: 'one'`) or
 * `in-use` (`details.ids`: a job reads a trashed frame that the purge of the trash would delete) before anything changes, `not-empty` with no fate while it holds «добірки» or board notes (`details.selections`, `details.notes`), and at the end when a project came in meanwhile;
 * `INVALID_INPUT` for `into` the workspace itself or a `project` that is not a live project of `into`.
 */
export const makeDeleteWorkspace = (deps: DeleteWorkspaceDeps): DeleteWorkspace => {
  const lane = makeSerialLane();
  return (input) =>
    lane.run(async () => {
      const { fate } = input;
      const workspace = requireWorkspace(deps.workspaces, input.id);
      refuseUndeletable(deps.workspaces, workspace);
      if (fate === undefined) {
        await clearEmptyProjects(deps, workspace, liveProjectsOf(deps.projects, workspace));
        await deps.remove({ id: workspace.id });
        return { id: workspace.id, fate: 'empty', projects: 0, frames: 0, trashed: 0 };
      }
      const live = liveProjectsOf(deps.projects, workspace);
      const carryOut = planFor(deps, workspace, live, fate);
      const counts = countsOf(deps, workspace, live);
      return { id: workspace.id, ...counts, ...(await carryOut()) };
    });
};
