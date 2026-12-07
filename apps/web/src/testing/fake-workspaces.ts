import {
  ANONYMOUS_PROJECT_NAME,
  ANONYMOUS_PROJECT_SLUG,
  ANONYMOUS_WORKSPACE_NAME,
  apiContract,
  blockPlaced,
  freeName,
  MAIN_WORKSPACE_ID,
  placementOf,
  ProjectSchema,
  sameName,
  slugify,
  uniqueSlug,
  WorkspaceSchema,
} from '@onart/contracts';

import { ensureFakeProject } from './fake-default-project.ts';
import { refusal } from './fake-refusal.ts';

import type {
  MaterialIcon,
  Project,
  Workspace,
  WorkspaceDeleteFate,
  WorkspaceDeleteInput,
  WorkspaceOrderInput,
  WorkspaceSetLookInput,
  WorkspaceSetStorageInput,
} from '@onart/contracts';
import type { Refusal } from './fake-refusal.ts';
import type { FakeStudio } from './fake-studio.ts';

let workspaceCount = 0;

/** A normal workspace as `workspaces.list` returns it, built through the contract's schema; ids count up. */
export const fakeWorkspace = (name: string, position = 0): Workspace => {
  workspaceCount += 1;
  return WorkspaceSchema.parse({
    id: `wsp_${String(workspaceCount).padStart(10, '0')}`,
    name,
    kind: 'normal',
    position,
    createdAt: '2026-10-17T10:00:00.000Z',
  });
};

/** «Основний», the workspace every project of a fake studio starts in (the id a migrated studio has). */
const mainWorkspace = (): Workspace =>
  WorkspaceSchema.parse({
    id: MAIN_WORKSPACE_ID,
    name: 'Основний',
    kind: 'normal',
    position: 0,
    createdAt: '2026-10-17T10:00:00.000Z',
  });

/** The refusal a `workspaces.*` call meets: the test's one-shot one, else `reason` when `refuse` holds, else nothing. */
const workspaceRefusal = (studio: FakeStudio, refuse: Refusal | null): Promise<never> | null => {
  const once = studio.refuseNext.workspace;
  studio.refuseNext.workspace = undefined;
  const refused = once ?? refuse;
  return refused === null ? null : Promise.reject(refusal(refused));
};
/** Changes workspace `id` by `change` and answers it; `NOT_FOUND` for an unknown one, else the refusal `conflict` names. */
const changeWorkspace = (
  studio: FakeStudio,
  id: string,
  change: Partial<Workspace>,
  conflict: Refusal | null = null,
): Promise<Workspace> => {
  const at = studio.workspaces.findIndex((one) => one.id === id);
  const found = studio.workspaces[at];
  const refused = workspaceRefusal(studio, found === undefined ? { code: 'NOT_FOUND' } : conflict);
  if (refused !== null || found === undefined) {
    return refused ?? Promise.reject(refusal({ code: 'NOT_FOUND' }));
  }
  const changed = { ...found, ...change };
  studio.workspaces[at] = changed;
  return Promise.resolve(structuredClone(changed));
};

/** What the fake holds for workspace `id`: its projects, and their active and trashed frames. */
const holdings = (studio: FakeStudio, id: string) => {
  const projects = studio.projects.filter((project) => project.workspaceId === id);
  const frames = studio.frames.filter((frame) =>
    projects.some((project) => project.id === frame.projectId),
  );
  const trashed = frames.filter((frame) => frame.status === 'trashed');
  return {
    projects,
    frames,
    trashed,
    active: frames.filter((frame) => (frame.status ?? 'active') === 'active'),
  };
};

/** The project a delete into one project makes: named after the deleted workspace, in `into`. */
const gatheringProject = (studio: FakeStudio, workspace: Workspace, into: string): Project => {
  const name = freeName(
    studio.projects.map((project) => project.name),
    workspace.name,
  );
  const slug = uniqueSlug(slugify(name), new Set(studio.projects.map((project) => project.slug)));
  return ProjectSchema.parse({
    id: `prj_7${workspace.id.slice(5)}`,
    slug,
    name,
    workspaceId: into,
    outputRoot: { win: `E:\\out\\${slug}`, wsl: `/mnt/e/out/${slug}` },
    createdAt: '2026-10-17T10:00:00.000Z',
  });
};

/** The frames of a fake studio after a delete: a purge drops the workspace's, a move keeps them (the trashed ones only with the trash), into `made` when there is one. */
const framesAfter = (
  studio: FakeStudio,
  mine: ReadonlySet<string>,
  move: Extract<WorkspaceDeleteFate, { kind: 'move' }> | undefined,
  made: Project | undefined,
) =>
  studio.frames
    .filter(
      (frame) =>
        !mine.has(frame.projectId) ||
        (move !== undefined && (frame.status !== 'trashed' || move.trash)),
    )
    .map((frame) =>
      mine.has(frame.projectId) && made !== undefined ? { ...frame, projectId: made.id } : frame,
    );

/** The projects of a fake studio after a delete: the workspace's are gone (a purge, or into `made`) or move to `into`. */
const projectsAfter = (
  studio: FakeStudio,
  mine: ReadonlySet<string>,
  move: Extract<WorkspaceDeleteFate, { kind: 'move' }> | undefined,
  made: Project | undefined,
) => {
  const rest = studio.projects.filter((project) => !mine.has(project.id));
  if (made !== undefined) {
    return [...rest, made];
  }
  return move === undefined
    ? rest
    : studio.projects.map((project) =>
        mine.has(project.id) ? { ...project, workspaceId: move.into } : project,
      );
};

/** How a delete is told in its answer: `empty` without a fate, else the fate's own word. */
const outcomeOf = (fate: WorkspaceDeleteFate | undefined) =>
  fate === undefined ? 'empty' : fate.kind === 'purge' ? 'purge' : fate.keep;

/**
 * `workspaces.delete` over the fake: records the call; without a fate only an empty workspace goes (one whose projects hold no frame
 * counts; `not-empty` otherwise); a purge drops its projects and their frames; a move re-homes the projects (`projects`) or the frames into a
 * new project named after the workspace (`one`), and the trashed frames follow or go. The answer counts what the call dealt with.
 */
const deleteWorkspace = (studio: FakeStudio, input: WorkspaceDeleteInput) => {
  studio.workspaceCalls.deleted.push(input);
  const { fate } = input;
  const workspace = studio.workspaces.find((one) => one.id === input.id);
  const held = holdings(studio, input.id);
  const refused = workspaceRefusal(
    studio,
    fate === undefined && held.active.length + held.trashed.length > 0
      ? { code: 'CONFLICT', reason: 'not-empty' }
      : null,
  );
  if (refused !== null || workspace === undefined) {
    return refused ?? Promise.reject(refusal({ code: 'NOT_FOUND' }));
  }
  const mine = new Set<string>(held.projects.map((project) => project.id));
  const move = fate?.kind === 'move' ? fate : undefined;
  const made = move?.keep === 'one' ? gatheringProject(studio, workspace, move.into) : undefined;
  studio.frames = framesAfter(studio, mine, move, made);
  studio.projects = projectsAfter(studio, mine, move, made);
  studio.workspaces = studio.workspaces.filter((one) => one.id !== input.id);
  return Promise.resolve({
    id: input.id,
    fate: outcomeOf(fate),
    // without a fate only projects that hold nothing went, and the answer counts none
    projects: fate === undefined ? 0 : held.projects.length,
    frames: held.active.length,
    trashed: held.trashed.length,
    ...(made === undefined ? {} : { project: made.id }),
  });
};

/** `workspaces.order` over the fake: the workspace takes its place in `studio.workspaces` (the list is the order) and every place is written again, highest first. */
const orderWorkspace = (studio: FakeStudio, input: WorkspaceOrderInput) => {
  studio.workspaceCalls.ordered.push(input);
  const known = studio.workspaces.some((one) => one.id === input.id && one.kind === 'normal');
  const refused = workspaceRefusal(studio, known ? null : { code: 'NOT_FOUND' });
  if (refused !== null) {
    return refused;
  }
  // the list is the order: the workspace takes its place in it and every place is written again, highest first
  const own = studio.workspaces.filter((one) => one.kind === 'normal');
  const placed = blockPlaced(
    own,
    (one) => one.id === input.id,
    placementOf(input),
    (one) => one.id,
  );
  const rest = studio.workspaces.filter((one) => one.kind !== 'normal');
  studio.workspaces = [...placed, ...rest].map((one, index, all) => ({
    ...one,
    position: all.length - index,
  }));
  return Promise.resolve(structuredClone(studio.workspaces.find((one) => one.id === input.id)));
};

/** `workspaces.contents` over the fake: the frames it holds, and the references, texts, «добірки» and notes a test says it holds (`studio.held`). */
const workspaceContents = (studio: FakeStudio, input: { id: string }) => {
  const found = studio.workspaces.find((one) => one.id === input.id && one.kind === 'normal');
  const refused = workspaceRefusal(studio, found === undefined ? { code: 'NOT_FOUND' } : null);
  if (refused !== null) {
    return refused;
  }
  const held = holdings(studio, input.id);
  return Promise.resolve({
    projects: held.projects.length,
    frames: held.active.length,
    trashed: held.trashed.length,
    refs: held.projects.reduce((sum, one) => sum + (studio.held.projects[one.id]?.refs ?? 0), 0),
    texts: held.projects.reduce((sum, one) => sum + (studio.held.projects[one.id]?.texts ?? 0), 0),
    selections: studio.held.workspaces[input.id]?.selections ?? 0,
    notes: studio.held.workspaces[input.id]?.notes ?? 0,
    projectNotes: studio.held.workspaces[input.id]?.projectNotes ?? 0,
    trashNotes: studio.held.workspaces[input.id]?.trashNotes ?? 0,
    outside: [],
  });
};

/** `workspaces.*` over `studio.workspaces` and `studio.projects`: the calls are recorded and the studio's refusals kept (a name in use, not empty). */
const workspacesApi = (studio: FakeStudio) => ({
  list: () => Promise.resolve(structuredClone(studio.workspaces)),
  add: (input: { name: string }) => {
    studio.workspaceCalls.added.push(input);
    const taken = studio.workspaces.some((one) => sameName(one.name, input.name));
    const refused = workspaceRefusal(
      studio,
      taken ? { code: 'CONFLICT', reason: 'name-taken' } : null,
    );
    if (refused !== null) {
      return refused;
    }
    // last in his order: one below the lowest place
    const made = fakeWorkspace(
      input.name,
      Math.min(0, ...studio.workspaces.map((one) => one.position)) - 1,
    );
    studio.workspaces.push(made);
    // a new workspace starts with an empty project
    ensureFakeProject(studio, made.id);
    return Promise.resolve(structuredClone(made));
  },
  rename: (input: { id: string; name: string }) => {
    studio.workspaceCalls.renamed.push(input);
    const taken = studio.workspaces.some(
      (one) => one.id !== input.id && sameName(one.name, input.name),
    );
    return changeWorkspace(
      studio,
      input.id,
      { name: input.name.trim() },
      taken ? { code: 'CONFLICT', reason: 'name-taken' } : null,
    );
  },
  setLook: (input: WorkspaceSetLookInput) => {
    studio.workspaceCalls.looked.push(input);
    return changeWorkspace(studio, input.id, {
      ...(input.icon === undefined ? {} : { icon: input.icon }),
      ...(input.color === undefined ? {} : { color: input.color }),
    });
  },
  setStorage: (input: WorkspaceSetStorageInput) => {
    studio.workspaceCalls.placed.push(input);
    return changeWorkspace(studio, input.id, {
      storageRoot: input.root === null ? null : { win: input.root, wsl: input.root },
    });
  },
  order: (input: WorkspaceOrderInput) => orderWorkspace(studio, input),
  contents: (input: { id: string }) => workspaceContents(studio, input),
  delete: (input: WorkspaceDeleteInput) => deleteWorkspace(studio, input),
  moveProject: (input: { projectId: string; workspaceId: string }) => {
    studio.workspaceCalls.moved.push(input);
    const at = studio.projects.findIndex((project) => project.id === input.projectId);
    const found = studio.projects[at];
    const refused = workspaceRefusal(studio, found === undefined ? { code: 'NOT_FOUND' } : null);
    if (refused !== null || found === undefined) {
      return refused ?? Promise.reject(refusal({ code: 'NOT_FOUND' }));
    }
    const moved = { ...found, workspaceId: input.workspaceId as Project['workspaceId'] };
    studio.projects[at] = moved;
    // the workspace its last project left gets an empty one
    ensureFakeProject(studio, found.workspaceId);
    return Promise.resolve(structuredClone(moved));
  },
});

/**
 * Whether a frame of the fake lists is in a project of `workspaceId` (any workspace when none is asked for). A frame of a
 * project the fake does not list belongs to «Основний», as every project of a migrated studio does.
 */
export const inFakeWorkspace = (
  studio: Pick<FakeStudio, 'projects'>,
  frame: { projectId: string },
  workspaceId: string | undefined,
): boolean =>
  workspaceId === undefined ||
  (studio.projects.find((project) => project.id === frame.projectId)?.workspaceId ??
    MAIN_WORKSPACE_ID) === workspaceId;

/**
 * The state a fake studio keeps for workspaces: «Основний» alone, and the records of the `workspaces.*` calls; `materialIcons` is what
 * `looks.materialIcons` answers: the list of Material Symbols (empty to begin with), or `'offline'` for a studio that is offline with none kept.
 */
export const workspaceState = () => ({
  anonymous: { unsaved: 0, starts: 0, ends: [] as boolean[] },
  workspaces: [mainWorkspace()],
  workspaceCalls: {
    added: [] as { name: string }[],
    renamed: [] as { id: string; name: string }[],
    looked: [] as WorkspaceSetLookInput[],
    placed: [] as WorkspaceSetStorageInput[],
    deleted: [] as WorkspaceDeleteInput[],
    moved: [] as { projectId: string; workspaceId: string }[],
    ordered: [] as WorkspaceOrderInput[],
  },
  held: { projects: {}, workspaces: {} },
  materialIcons: [] as MaterialIcon[] | 'offline',
});

/** The anonymous workspace of the fake studio, or undefined while no session lives. */
const sessionOf = (studio: FakeStudio): Workspace | undefined =>
  studio.workspaces.find((one) => one.kind === 'anonymous');

/** The project «Сеанс» of the session `workspace`, as the contract shapes it. */
const sessionProject = (workspace: Workspace): Project =>
  ProjectSchema.parse({
    id: `prj_9${workspace.id.slice(5)}`,
    slug: ANONYMOUS_PROJECT_SLUG,
    name: ANONYMOUS_PROJECT_NAME,
    workspaceId: workspace.id,
    outputRoot: { win: 'E:\\anonymous', wsl: '/mnt/e/anonymous' },
    createdAt: '2026-10-17T10:00:00.000Z',
  });

/**
 * `anonymous.*` over the fake: `start` makes the workspace of kind `anonymous` with its project «Сеанс» (a live session is
 * answered as it is), `status` counts `studio.anonymous.unsaved`, `end` refuses with `CONFLICT` `unsaved` while frames remain
 * and `discard` is false, else drops the workspace and its project.
 */
const anonymousApi = (studio: FakeStudio) => ({
  start: () => {
    studio.anonymous.starts += 1;
    let workspace = sessionOf(studio);
    if (workspace === undefined) {
      workspace = { ...fakeWorkspace(ANONYMOUS_WORKSPACE_NAME, 99), kind: 'anonymous' };
      studio.workspaces.push(workspace);
      studio.projects.push(sessionProject(workspace));
    }
    return Promise.resolve({ workspaceId: workspace.id, projectId: sessionProject(workspace).id });
  },
  status: () => {
    const workspace = sessionOf(studio);
    return Promise.resolve(
      workspace === undefined
        ? { active: false, unsaved: 0 }
        : { active: true, workspaceId: workspace.id, unsaved: studio.anonymous.unsaved },
    );
  },
  end: (input: { discard: boolean }) => {
    studio.anonymous.ends.push(input.discard);
    const workspace = sessionOf(studio);
    if (workspace === undefined) {
      return Promise.resolve({ ended: false });
    }
    if (studio.anonymous.unsaved > 0 && !input.discard) {
      return Promise.reject(
        Object.assign(new Error('refused: CONFLICT unsaved'), {
          code: 'CONFLICT',
          data: { reason: 'unsaved', unsaved: studio.anonymous.unsaved },
        }),
      );
    }
    studio.workspaces = studio.workspaces.filter((one) => one.id !== workspace.id);
    studio.projects = studio.projects.filter((one) => one.workspaceId !== workspace.id);
    return Promise.resolve({ ended: true });
  },
});

/** Stubs the whole group of the contract (so the others keep their shape), then lays the fake's procedures over it. */
const groupOf = (name: 'workspaces' | 'anonymous' | 'looks', fakes: object): object => ({
  ...Object.fromEntries(
    Object.keys(apiContract[name]).map((one) => [
      one,
      () => Promise.reject(new Error(`not faked: ${name}.${one}`)),
    ]),
  ),
  ...fakes,
});

/** Gives `studio`'s client its `workspaces` and `anonymous` groups; returns `studio`. */
export const withWorkspaces = (studio: FakeStudio): FakeStudio => {
  studio.client = {
    ...(studio.client as unknown as Record<string, unknown>),
    workspaces: groupOf('workspaces', workspacesApi(studio)),
    anonymous: groupOf('anonymous', anonymousApi(studio)),
    looks: groupOf('looks', {
      materialIcons: () =>
        studio.materialIcons === 'offline'
          ? Promise.reject(refusal({ code: 'CONFLICT', reason: 'offline' }))
          : Promise.resolve(structuredClone(studio.materialIcons)),
    }),
  } as unknown as FakeStudio['client'];
  return studio;
};
