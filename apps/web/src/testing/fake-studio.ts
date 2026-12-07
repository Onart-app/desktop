import { fakeMemory } from './fake-memory.ts';
import { projectOrderApi } from './fake-project-order.ts';
import { deleteProject, undeleteProject } from './fake-project-trash.ts';
import { refusal } from './fake-refusal.ts';
import { collectionState, inFakeCollection, withCollections } from './fake-collections.ts';
import { inFakeWorkspace, withWorkspaces, workspaceState } from './fake-workspaces.ts';
import {
  apiContract,
  MAIN_WORKSPACE_ID,
  passesFavorite,
  passesVote,
  ProjectSchema,
  SystemStatusSchema,
} from '@onart/contracts';

import type { StudioClient } from '../shared/api/index.ts';
import type { Refusal } from './fake-refusal.ts';
import type {
  Collection,
  Project,
  ProjectEntry,
  ProjectOrderInput,
  QueueClearResult,
  StudioEvent,
  SystemStatus,
  Vote,
  VoteFilter,
  Workspace,
  WorkspaceSetLookInput,
  WorkspaceOrderInput,
  WorkspaceSetStorageInput,
} from '@onart/contracts';

let projectCount = 0;

/** A project as `projects.list` returns it, built through the contract's schema; ids count up. */
export const fakeProject = (
  slug: string,
  name = slug,
  workspaceId: Project['workspaceId'] = MAIN_WORKSPACE_ID,
): Project => {
  projectCount += 1;
  return ProjectSchema.parse({
    id: `prj_${String(projectCount).padStart(10, '0')}`,
    slug,
    name,
    workspaceId,
    outputRoot: { win: `E:\\out\\${slug}`, wsl: `/mnt/e/out/${slug}` },
    createdAt: '2026-10-17T10:00:00.000Z',
  });
};

/** A frame the fake lists: only what the shell reads (its project, its vote). */
export interface FakeFrame {
  /** The frame's id, when the fake gives one (the gallery's do): a project sent to the trash names it in `trashed`. */
  id?: string;
  projectId: string;
  vote?: Vote;
  /** In «Обране»; absent: not. */
  favorite?: boolean;
  /** Absent: active. A count lists the trashed ones only when it asks for them (`trashed`), and never the purged. */
  status?: 'active' | 'trashed' | 'purged';
}

/** A `system.status` answer: ready engine, empty queue. */
const fakeStatus = (): SystemStatus =>
  SystemStatusSchema.parse({
    version: '0.0.0-test',
    startedAt: '2026-10-17T10:00:00.000Z',
    engine: { kind: 'stub', state: 'ready', model: null },
    queue: { paused: false, running: null, queued: 0, waitingGpu: 0, llm: [] },
    gpu: null,
    disks: [],
  });

/**
 * The panel's order (the same rule as core's `orderProjects`, written once for the fakes): the pinned
 * block, then the rest, each by the user's own place, higher first (`places`; a project without one stands where it is in
 * `projects`, the first of the array highest), tie: id.
 */
function orderFakeProjects(
  entries: readonly ProjectEntry[],
  places: Readonly<Record<string, number>>,
): ProjectEntry[] {
  const placeOf = (entry: ProjectEntry): number =>
    places[entry.id] ?? -entries.findIndex((one) => one.id === entry.id);
  const byPlace = (a: ProjectEntry, b: ProjectEntry): number =>
    placeOf(b) - placeOf(a) || a.id.localeCompare(b.id);
  const pinned = entries.filter((entry) => entry.pinnedAt !== undefined).sort(byPlace);
  const rest = entries.filter((entry) => entry.pinnedAt === undefined).sort(byPlace);
  return [...pinned, ...rest];
}

/** An in-memory studio for SPA tests: the data it answers with and a handle on its event stream. */
export interface FakeStudio extends Pick<ReturnType<typeof workspaceState>, 'materialIcons'> {
  /** The client the SPA is built on. Only the procedures the shell calls answer. */
  client: StudioClient;
  /** The projects `projects.list` answers next, as entries in the panel's order; change it, then `emit` the event that announces it. */
  projects: Project[];
  /** What `system.status` answers next. */
  status: SystemStatus;
  /** The frames `frames.list` counts (`limit` and `vote` honoured, no paging); the fake lists them as bare objects. */
  frames: FakeFrame[];
  /** The inputs of every `projects.add` call, in order; each adds the project to `projects`. */
  added: unknown[];
  /** The inputs of every `threads.ensure` call, in order. */
  ensured: unknown[];
  /** The inputs of every `projects.rename` call, in order; each renames the project in `projects`. */
  renamed: { id: string; name: string }[];
  /** The inputs of every `projects.pin` call, in order; each sets or clears `pinnedAt` of the project in `projects`. */
  pinned: { id: string; pinned: boolean }[];
  /** The inputs of every `projects.order` call, in order; each pins or unpins and gives the project its place among its section's, higher first (`places`). */
  ordered: ProjectOrderInput[];
  /** The workspaces `workspaces.list` answers, in the user's order (the list is the order; `position` is only what a test sets); «Основний» alone to begin with. */
  workspaces: Workspace[];
  /** What `projects.contents` and `workspaces.contents` count besides the frames the fake holds: references and saved texts by project, «добірки» and board notes by workspace. */
  held: {
    projects: Record<string, { refs?: number; texts?: number }>;
    workspaces: Record<
      string,
      { selections?: number; notes?: number; projectNotes?: number; trashNotes?: number }
    >;
  };
  /** The inputs of every `workspaces.*` call, in order; add, rename and delete change `workspaces`, a move changes the project in `projects`. */
  workspaceCalls: {
    added: { name: string }[];
    renamed: { id: string; name: string }[];
    looked: WorkspaceSetLookInput[];
    placed: WorkspaceSetStorageInput[];
    deleted: { id: string }[];
    moved: { projectId: string; workspaceId: string }[];
    /** The inputs of every `workspaces.order` call; each puts the workspace at its place in `workspaces`. */
    ordered: WorkspaceOrderInput[];
  };
  /** The anonymous session: `anonymous.*` start it (a workspace of that kind and its project «Сеанс») and end it; `unsaved` is the count of frames an end would delete, `ends` the `discard` of every end call. */
  anonymous: { unsaved: number; starts: number; ends: boolean[] };
  /** The collections `collections.list` answers, who is in each and the calls made: `collections.*` change them and send `collection.changed`; `frames.list { collection }` keeps the members. */
  collections: Collection[];
  collectionMembers: Record<string, string[]>;
  collectionCalls: ReturnType<typeof collectionState>['collectionCalls'];
  /** The user's own place of a project by id, higher first: `projects.add` and an unpin take one above the highest, a pin one below the lowest; a project with none stands where it is in `projects`. */
  places: Record<string, number>;
  /** The last activity of a project by id (an ISO time); a project with none is as active as its creation. */
  activeAt: Record<string, string>;
  /** The projects whose folder `projects.list` reports gone: their entries carry `folderMissing`. */
  lostFolders: Set<string>;
  /** The count of active frames `projects.list` gives a project; the default counts `frames`, a richer fake (the gallery's) replaces it. */
  countFrames: (projectId: string) => number;
  /** The inputs of every `projects.delete` call, in order; each drops the project (and the frames of `frames`) from the fake. */
  deleted: { id: string; ifEmpty?: true; purge?: true }[];
  /** The projects a plain `projects.delete` sent to the trash, and the inputs of every `projects.undelete` call, in order. */
  trashedProjects: Project[];
  undeleted: { id: string }[];
  /** Makes the next `projects.rename` / `projects.delete` / `projects.pin` / `projects.add` refuse once with a code and a typed `reason`, as the studio does. */
  refuseNext: {
    rename?: Refusal | undefined;
    delete?: Refusal | undefined;
    pin?: Refusal | undefined;
    add?: Refusal | undefined;
    /** The next `workspaces.*` call, whichever it is. */
    workspace?: Refusal | undefined;
  };
  /** When set, `projects.delete` waits for it before it drops the project: the row is busy meanwhile. */
  deleteGate: Promise<void> | null;
  /** Called with the project's id after `projects.delete` dropped it: a richer fake drops what it holds of it. */
  onDelete: ((id: string) => void) | null;
  /** `queue.clear`: how many times it was called, and what it answers next (the turns the undo resubmits, in queue order). */
  clear: { calls: number; result: QueueClearResult };
  /** How many times each procedure was called. */
  calls: { projectsList: number; systemStatus: number; framesList: number };
  /** The `lastEventId` of every `events` call, in order: what each reconnect resumed from. */
  eventCalls: (string | undefined)[];
  /** Sends an event down the open stream. */
  emit: (event: StudioEvent | { id: number; type: string; at: string; data: unknown }) => void;
  /** Ends the open stream, as a restarting server would. */
  drop: () => void;
  /** Makes the next `events` calls fail until `false`, as an unreachable server would. */
  refuseEvents: (refuse: boolean) => void;
}

interface Feed {
  push: (event: unknown) => void;
  end: () => void;
  events: AsyncIterable<unknown>;
}

const makeFeed = (signal: AbortSignal | undefined): Feed => {
  const queue: unknown[] = [];
  let ended = false;
  let wake: (() => void) | undefined;
  const poke = (): void => {
    wake?.();
    wake = undefined;
  };
  const end = (): void => {
    ended = true;
    poke();
  };
  signal?.addEventListener('abort', end);
  return {
    push: (event) => {
      queue.push(event);
      poke();
    },
    end,
    events: {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          const next = queue.shift();
          if (next !== undefined) {
            yield next;
          } else if (ended) {
            return;
          } else {
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          }
        }
      },
    },
  };
};

interface Stubs {
  [name: string]: Stubs | (() => Promise<unknown>);
}

/** The procedures a fake studio answers without a test's help: an idle PC's model memory, nothing loaded. */
const ANSWERED: Readonly<Record<string, () => Promise<unknown>>> = {
  'memory.status': () => Promise.resolve(fakeMemory()),
};

/** Every procedure of the contract as a call that fails, so the client has the real shape (`ANSWERED` ones answer). */
const unfaked = (node: object, path: string[] = []): Stubs =>
  Object.fromEntries(
    Object.entries(node).map(([name, child]: [string, object]) => [
      name,
      '~orpc' in child
        ? (ANSWERED[[...path, name].join('.')] ??
          (() => Promise.reject(new Error(`not faked: ${[...path, name].join('.')}`))))
        : unfaked(child, [...path, name]),
    ]),
  );

/** Changes one project of `studio.projects` for a rename or a pin: the call's one-shot refusal first, `NOT_FOUND` for an unknown id; answers the project as stored. */
const editProject = (
  studio: FakeStudio,
  id: string,
  once: 'rename' | 'pin',
  change: (project: Project) => Project,
) => {
  const refused = studio.refuseNext[once];
  studio.refuseNext[once] = undefined;
  if (refused !== undefined) {
    return Promise.reject(refusal(refused));
  }
  const at = studio.projects.findIndex((project) => project.id === id);
  const project = studio.projects[at];
  if (project === undefined) {
    return Promise.reject(refusal({ code: 'NOT_FOUND' }));
  }
  const next = change(project);
  studio.projects[at] = next;
  return Promise.resolve(structuredClone(next));
};

/** `projects.rename`: records the call and renames the project in `studio.projects`. */
const renameProject = (studio: FakeStudio, input: { id: string; name: string }) => {
  studio.renamed.push(input);
  return editProject(studio, input.id, 'rename', (project) => ({
    ...project,
    name: input.name.trim(),
  }));
};

let pinCount = 0;

/** One above the highest place a project holds (first) or one below the lowest (last); those without one count as their index, see `orderFakeProjects`. */
const edgePlace = (studio: FakeStudio, end: 'first' | 'last'): number => {
  const held = studio.projects.map((project, index) => studio.places[project.id] ?? -index);
  return end === 'first' ? Math.max(0, ...held) + 1 : Math.min(0, ...held) - 1;
};

/** `projects.pin`: records the call and sets (a time that counts up) or clears `pinnedAt` of the project; the same state changes nothing. */
const pinProject = (studio: FakeStudio, input: { id: string; pinned: boolean }) => {
  studio.pinned.push(input);
  return editProject(studio, input.id, 'pin', (project) => {
    if (input.pinned) {
      if (project.pinnedAt !== undefined) {
        return project;
      }
      pinCount += 1;
      studio.places[project.id] = edgePlace(studio, 'last');
      return {
        ...project,
        pinnedAt: new Date(Date.UTC(2026, 9, 18, 0, 0, pinCount)).toISOString(),
      };
    }
    const unpinned: Project = { ...project };
    if (project.pinnedAt !== undefined) {
      studio.places[project.id] = edgePlace(studio, 'first');
    }
    delete unpinned.pinnedAt;
    return unpinned;
  });
};

/** `projects.list`: the projects as entries (activity, active-frame count) in the panel's order. */
const listProjects = (studio: FakeStudio): ProjectEntry[] =>
  orderFakeProjects(
    studio.projects.map((project) => ({
      ...project,
      activeAt: studio.activeAt[project.id] ?? project.createdAt,
      frames: studio.countFrames(project.id),
      ...(studio.lostFolders.has(project.id) ? { folderMissing: true as const } : {}),
    })),
    studio.places,
  );

/** What `projects.add` receives from the SPA. */
interface ProjectAddCall {
  slug: string;
  name?: string;
  /** Absent: the studio makes the folder in the workspace's place; the fake takes `E:\out\<slug>`. */
  outputRoot?: string;
}

/** `projects.add`: records the call and adds the project to `studio.projects`. */
const addProject = (studio: FakeStudio, input: ProjectAddCall): Promise<Project> => {
  const refused = studio.refuseNext.add;
  studio.refuseNext.add = undefined;
  if (refused !== undefined) {
    return Promise.reject(refusal(refused));
  }
  studio.added.push(input);
  const project = fakeProject(input.slug, input.name ?? input.slug);
  // a new project is the newest work: it lands first among the recent ones
  const added = {
    ...project,
    ...(input.outputRoot === undefined
      ? {}
      : { outputRoot: { win: input.outputRoot, wsl: input.outputRoot } }),
    createdAt: new Date().toISOString(),
  };
  studio.projects.push(added);
  studio.places[added.id] = edgePlace(studio, 'first');
  return Promise.resolve(structuredClone(added));
};

/** `threads.ensure`: records the call and answers a thread whose id follows the project's. */
const ensureThread = (studio: FakeStudio, input: { projectId: string; slug: string }) => {
  studio.ensured.push(input);
  return Promise.resolve({
    id: `thr_${input.projectId.slice(-10)}`,
    projectId: input.projectId,
    slug: input.slug,
    createdAt: '2026-10-17T10:00:00.000Z',
  });
};

/** What `frames.list` receives from the SPA's counts. */
interface FramesQuery {
  workspaceId?: string;
  projectId?: string;
  vote?: VoteFilter;
  favorite?: boolean;
  collection?: string;
  trashed?: boolean;
  limit?: number;
}

/** `frames.list` over `studio.frames`: the `projectId`, `workspaceId`, `vote`, `favorite` and `trashed` filters and the `limit`, one page. */
const listFrames = (studio: FakeStudio, input: FramesQuery) => {
  studio.calls.framesList += 1;
  const items = studio.frames.filter(
    (frame) =>
      (frame.status ?? 'active') === (input.trashed === true ? 'trashed' : 'active') &&
      (input.projectId === undefined || frame.projectId === input.projectId) &&
      inFakeWorkspace(studio, frame, input.workspaceId) &&
      passesVote(frame.vote, input.vote) &&
      passesFavorite(frame.favorite, input.favorite) &&
      (input.collection === undefined ||
        (frame.id !== undefined && inFakeCollection(studio, frame.id, input.collection))),
  );
  // a bare frame is the user's, as a real one always names its author
  const listed = items.map((frame) => ({ author: 'user', ...frame }));
  return Promise.resolve({ items: listed.slice(0, input.limit), nextCursor: null });
};

/** The empty records of the calls the shell's own procedures keep (`added`, `ensured`, `renamed`, `deleted`, `pinned`), and the empty collections. */
const recordedCalls = () => ({
  added: [],
  ensured: [],
  renamed: [],
  deleted: [],
  trashedProjects: [],
  undeleted: [],
  pinned: [],
  ordered: [],
  lostFolders: new Set<string>(),
  ...collectionState(),
});

/** Builds a `FakeStudio` with one project and a ready status. */
export function makeFakeStudio(): FakeStudio {
  let feed: Feed | undefined;
  let refuse = false;
  const studio: FakeStudio = {
    projects: [fakeProject('sandbox', 'Sandbox')],
    status: fakeStatus(),
    frames: [],
    ...recordedCalls(),
    ...workspaceState(),
    clear: { calls: 0, result: { turns: [] } },
    activeAt: {},
    places: {},
    countFrames: (projectId) =>
      studio.frames.filter(
        (frame) => frame.projectId === projectId && (frame.status ?? 'active') === 'active',
      ).length,
    refuseNext: {},
    deleteGate: null,
    onDelete: null,
    calls: { projectsList: 0, systemStatus: 0, framesList: 0 },
    eventCalls: [],
    emit: (event) => {
      feed?.push(event);
    },
    drop: () => {
      feed?.end();
    },
    refuseEvents: (value) => {
      refuse = value;
    },
    client: {
      ...unfaked(apiContract),
      projects: {
        ...unfaked(apiContract.projects),
        list: () => {
          studio.calls.projectsList += 1;
          return Promise.resolve(structuredClone(listProjects(studio)));
        },
        add: (input: ProjectAddCall) => addProject(studio, input),
        rename: (input: { id: string; name: string }) => renameProject(studio, input),
        delete: (input: { id: string; ifEmpty?: true; purge?: true }) =>
          deleteProject(studio, input),
        undelete: (input: { id: string }) => undeleteProject(studio, input),
        pin: (input: { id: string; pinned: boolean }) => pinProject(studio, input),
        ...projectOrderApi(() => studio, listProjects),
      },
      queue: {
        ...unfaked(apiContract.queue),
        clear: () => {
          studio.clear.calls += 1;
          return Promise.resolve(structuredClone(studio.clear.result));
        },
      },
      threads: {
        ...unfaked(apiContract.threads),
        ensure: (input: { projectId: string; slug: string }) => ensureThread(studio, input),
      },
      frames: {
        ...unfaked(apiContract.frames),
        list: (input: FramesQuery) => listFrames(studio, input),
      },
      system: {
        ...unfaked(apiContract.system),
        status: () => {
          studio.calls.systemStatus += 1;
          return Promise.resolve(structuredClone(studio.status));
        },
      },
      events: (_input: undefined, options: { signal?: AbortSignal; lastEventId?: string }) => {
        studio.eventCalls.push(options.lastEventId);
        if (refuse) {
          return Promise.reject(new Error('studio unreachable'));
        }
        feed = makeFeed(options.signal);
        return Promise.resolve(feed.events);
      },
      // Only the shell's procedures answer; any other one rejects with `not faked: <name>`.
    } as unknown as StudioClient,
  };
  return withCollections(withWorkspaces(studio));
}
