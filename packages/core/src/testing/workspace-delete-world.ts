import { MAIN_WORKSPACE_ID } from '@onart/contracts';

import {
  frameIdsOf,
  makeClearFolders,
  makeFilesOutOfReach,
  makeMoveAssets,
  makeMoveOut,
  ownRefCount,
  projectHolds,
} from '../frames/index.ts';
import { projectHoldsTexts, projectTextCount } from '../library/index.ts';
import { makeMemoryPresets } from '../library/testing/index.ts';
import {
  makeAddProject,
  makeDeleteProject,
  makeDeleteWorkspace,
  makeMoveProject,
  makeRemoveWorkspace,
  makeWorkspaceContents,
} from '../projects/index.ts';
import { makeMemoryTrashDisk } from '../frames/testing/index.ts';
import { purgeFrame, purgeIdOf, purgeProjectOf, setupPurge } from './purge-project-world.ts';

import type { PresetRepository } from '../library/index.ts';
import type { DeleteProjectDeps } from '../projects/index.ts';
import type {
  Asset,
  BoardNote,
  Frame,
  FrameId,
  Project,
  ProjectId,
  Workspace,
  WorkspaceId,
} from '@onart/contracts';

/** The fixture of the tests of `workspaces.delete` and `workspaces.contents`: the real frame actions and project removal on fakes. */

/** The workspace the tests delete. */
export const WORK: Workspace = {
  id: 'wsp_bbbbbbbbbb',
  name: 'Work',
  kind: 'normal',
  position: 1,
  createdAt: '2026-10-28T00:00:00.000Z',
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};
/** The anonymous session's workspace. */
export const SESSION_SPACE: Workspace = {
  ...WORK,
  id: 'wsp_aaaaaaaaaa',
  name: 'Session',
  kind: 'anonymous',
  position: 9,
};

const inWork = (slug: string, id: ProjectId, root?: string): Project => ({
  ...purgeProjectOf(slug, id, root),
  workspaceId: WORK.id,
});
export const BANNER = inWork('banner', 'prj_1111111111');
export const POSTER = inWork('poster', 'prj_2222222222');
export const BLANK = inWork('blank', 'prj_3333333333');
const OLD = inWork('old', 'prj_4444444444');
/** The project of «Основний» that no delete touches. */
const MINE = purgeProjectOf('mine', 'prj_5555555555');
/** A project of «Робота» rooted outside the gallery. */
export const ART = inWork('art', 'prj_6666666666', 'D:\\art');
/** The tombstone of «Робота». */
export const OLD_ID = OLD.id;

/** Where an asset of `project` with the content `digit` is stored. */
export const refPath = (project: Project, digit: string): string =>
  `${project.outputRoot.win}\\.onart\\refs\\${digit.repeat(64)}.png`;

/** A hook of a test: called with what the use case is about to act on, and may do something meanwhile. */
type Hook<T> = (arg: T) => Promise<unknown>;
const none = (): Promise<unknown> => Promise.resolve();

/** The frames of the fixture: see `workspaceWorld`. */
const fixtureFrames = () => [
  purgeFrame(1, BANNER),
  purgeFrame(2, BANNER, 't'),
  purgeFrame(3, BANNER),
  purgeFrame(4, BANNER),
  purgeFrame(5, POSTER),
  purgeFrame(6, POSTER),
  purgeFrame(7, OLD),
  purgeFrame(8, OLD),
  purgeFrame(9, MINE),
];

/** The hooks of a test: each runs before the step it names. */
interface Hooks {
  beforePurge: Hook<FrameId[]>;
  beforeDelete: Hook<ProjectId>;
  beforeEmptiedDelete: Hook<ProjectId>;
}

/** The purge world with the saved texts a project holds beside its frames. */
type TextWorld = ReturnType<typeof setupPurge> & {
  presets: PresetRepository;
  /** The «добірки» and the board notes a test says a workspace holds (their counts come from modules this world does not build). */
  held: {
    selections: Record<string, number>;
    notes: Record<string, Pick<BoardNote, 'projectId'>[]>;
  };
};

/** How a workspace delete counts and carries a project's saved texts. */
const textsOf = (presets: PresetRepository) => ({
  texts: (project: Project) => projectTextCount(presets, project.id),
  moveTexts: (from: Project, to: Project): void => {
    presets.moveToProject(from.id, to.id);
  },
});

/** What `projects.delete` with `ifEmpty` asks, as the server answers it (`projectHoldsAnything`): a frame, a reference or a saved text. */
const holdsOf =
  (s: TextWorld) =>
  (projectId: ProjectId): boolean =>
    projectHolds(s.repo, s.assets, projectId) || projectHoldsTexts(s.presets, projectId);

/** The «добірки» and board notes a test says a workspace holds, as both `workspaces.contents` and `workspaces.delete` read them. */
const heldOf = (s: TextWorld) => ({
  selections: (workspaceId: WorkspaceId) => s.held.selections[workspaceId] ?? 0,
  notes: (workspaceId: WorkspaceId) => s.held.notes[workspaceId] ?? [],
});

/** `workspaces.contents` over the world, the way the server wires it: the counts of the frames, references and texts are the real ones, the «добірки» and notes are `s.held`. */
const contentsOf = (
  s: TextWorld,
  deps: Pick<Parameters<typeof makeWorkspaceContents>[0], 'workspaces' | 'projects' | 'activity'>,
) =>
  makeWorkspaceContents({
    ...deps,
    refs: (project) => ownRefCount(s.assets, project),
    texts: (project) => projectTextCount(s.presets, project.id),
    ...heldOf(s),
    gallery: () => 'E:\\gallery',
  });

/** `workspaces.delete` and `workspaces.contents` over the frame actions of `s`, the way the server wires them. */
const wire = (s: TextWorld, running: ReadonlySet<ProjectId>, hooks: Hooks) => {
  const busy = (projectId: ProjectId): boolean => running.has(projectId);
  const holds = holdsOf(s);
  const deleting = (removeFiles: DeleteProjectDeps['removeFiles']) =>
    makeDeleteProject({
      projects: s.projects,
      bus: s.bus,
      busy,
      holds,
      quiet: (_projectId, work) => Promise.try(work),
      clock: s.clock,
      removeFiles,
    });
  const deleteProject = deleting(s.purgeProject);
  const deleteEmptied = deleting((project) => s.purgeProject(project, { emptied: true }));
  const deps = { workspaces: s.workspaces, projects: s.projects, bus: s.bus };
  const activity = {
    activeFrames: (id: ProjectId) => frameIdsOf(s.repo, id, 'active').length,
    trashedFrames: (id: ProjectId) => frameIdsOf(s.repo, id, 'trashed').length,
  };
  const moveProject = makeMoveProject({ ...deps, ids: s.ids, clock: s.clock });
  const remove = makeDeleteWorkspace({
    ...deps,
    activity,
    busy,
    holds,
    ...heldOf(s),
    frames: {
      idsOf: (projectId, status) => frameIdsOf(s.repo, projectId, status),
      refs: (project) => ownRefCount(s.assets, project),
      ...textsOf(s.presets),
      filesOutOfReach: makeFilesOutOfReach({ frames: s.repo, assets: s.assets, files: s.files }),
      inUse: (ids) => ids.filter((id) => s.inUse.has(id)),
      purge: async (ids) => {
        await hooks.beforePurge(ids);
        return s.purgeFrames({ ids });
      },
      move: makeMoveOut(s.repo, ({ ids, projectId }) =>
        s.moveFrames({ ids, projectId, rowOnlyIfGone: true }),
      ),
      clearFolders: makeClearFolders({
        files: s.files,
        projects: s.projects,
        exclusive: s.exclusive,
      }),
      moveAssets: makeMoveAssets({
        assets: s.assets,
        files: s.files,
        disk: makeMemoryTrashDisk(s.files),
      }),
    },
    deleteProject: async (input) => {
      await hooks.beforeDelete(input.id);
      return deleteProject(input);
    },
    deleteEmptiedProject: async (input) => {
      await hooks.beforeEmptiedDelete(input.id);
      return deleteEmptied(input);
    },
    moveProject,
    addProject: makeAddProject({
      ...deps,
      ids: s.ids,
      clock: s.clock,
      outputRootPolicy: () => undefined,
      gallery: () => 'E:\\gallery',
      occupied: () => false,
    }),
    remove: makeRemoveWorkspace({
      ...deps,
      endTombstone: s.endTombstone,
    }),
  });
  const contents = contentsOf(s, { ...deps, activity });
  return { remove, contents, deleteProject, moveProject };
};

/**
 * A workspace «Робота» of three live projects (`banner`, `poster` and the empty `blank`) with active frames 1–3 and 5 and
 * trashed frames 4 and 6, a tombstone `old` holding trashed frames 7 and 8, beside «Основний» with `mine` and its frame 9.
 * `running` holds the projects with a job, `inUse` the frames a job reads; the hooks run before the step they name (a test
 * makes it fail or lets something happen meanwhile).
 */
export const workspaceWorld = async (
  assets: Asset[] = [],
  extra: Project[] = [],
  moreFrames: Frame[] = [],
) => {
  const s = setupPurge([...fixtureFrames(), ...moreFrames], {
    owners: [BANNER, POSTER, BLANK, OLD, MINE, ...extra],
    assets,
    workspaces: [WORK, SESSION_SPACE],
    relocation: true,
  });
  await s.trashFrames({ ids: [4, 6, 7, 8].map(purgeIdOf) });
  s.projects.bury(OLD.id, '2026-10-29T00:00:00.000Z');
  s.bus.events.length = 0;

  const running = new Set<ProjectId>();
  const hooks: Hooks = {
    beforePurge: none,
    beforeDelete: none,
    beforeEmptiedDelete: none,
  };
  const world = {
    ...s,
    presets: makeMemoryPresets(),
    held: {
      selections: {} as Record<string, number>,
      notes: {} as Record<string, Pick<BoardNote, 'projectId'>[]>,
    },
  };
  return { ...world, running, hooks, ...wire(world, running, hooks) };
};

/** The world of a test. */
export type WorkspaceWorld = Awaited<ReturnType<typeof workspaceWorld>>;

/** The status of the n-th fixture frame. */
export const statusOf = (s: WorkspaceWorld, n: number): string | undefined =>
  s.repo.findById(purgeIdOf(n))?.status;
/** The statuses of the numbered frames. */
export const statuses = (s: WorkspaceWorld, ...ns: number[]): (string | undefined)[] =>
  ns.map((n) => statusOf(s, n));
/** `status` `n` times. */
export const times = (n: number, status: string): string[] =>
  Array.from({ length: n }, () => status);
/** The project the n-th fixture frame belongs to now. */
export const projectOf = (s: WorkspaceWorld, n: number): ProjectId | undefined =>
  s.repo.findById(purgeIdOf(n))?.projectId;
/** The active frames of a project, in its own order. */
export const activeIdsOf = (s: WorkspaceWorld, project: ProjectId): FrameId[] =>
  frameIdsOf(s.repo, project, 'active');
/** The slugs of the live projects of a workspace. */
export const slugsOf = (s: WorkspaceWorld, workspace: Workspace['id']): string[] =>
  s.projects
    .list()
    .filter((project) => project.workspaceId === workspace)
    .map((project) => project.slug);
/** The files left on the fake disk that are not preview caches. */
export const filesOf = (s: WorkspaceWorld): string[] =>
  [...s.files.disk.keys()].filter((path) => !path.startsWith('E:\\data')).sort();

/** What a refused call answered: its code and the typed `details`. */
export const refusalOf = async (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => undefined,
    (error: unknown) => {
      const { code, details } = error as {
        code: string;
        details?: { reason?: string; projects?: string[] };
      };
      return { code, reason: details?.reason, projects: details?.projects };
    },
  );

/** The error a call failed with. @throws {Error} when it did not fail. */
export const failure = async (
  work: Promise<unknown>,
): Promise<{ code: string; details: unknown }> =>
  work.then(
    () => {
      throw new Error('expected the call to fail');
    },
    (error: unknown) => error as { code: string; details: unknown },
  );

/** The fate `purge`. */
export const PURGE = { kind: 'purge' } as const;
/** The fate: everything into one project of «Основний» (`project` names the one an earlier call made). */
export const gather = (trash: boolean, project?: ProjectId) =>
  ({
    kind: 'move',
    into: MAIN_WORKSPACE_ID,
    keep: 'one',
    trash,
    ...(project === undefined ? {} : { project }),
  }) as const;
/** The fate: every project to «Основний» as it is. */
export const keepProjects = (trash: boolean) =>
  ({ kind: 'move', into: MAIN_WORKSPACE_ID, keep: 'projects', trash }) as const;
