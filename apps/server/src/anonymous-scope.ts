import { randomInt } from 'node:crypto';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import { ANONYMOUS_FOLDER, anonymousWorkspaceIds, EVENT_RETENTION } from '@onart/core';
import { ID_ALPHABET, ID_PREFIXES, ID_RANDOM_LENGTH } from '@onart/contracts';

import { makeSideView, WAITING_STATES } from './side-view.ts';

import type { SideResolver, SideView } from './side-view.ts';
import type {
  AssetId,
  FrameId,
  JobId,
  JobState,
  LlmTask,
  MemoryPartKey,
  ModelId,
  ProjectId,
  Side,
  ThreadId,
  TurnId,
  WorkspaceId,
} from '@onart/contracts';
import type { Stores } from './stores.ts';

/**
 * An id as every entity writes it (contracts' prefixes, alphabet and length). Only a whole string of this shape is looked up,
 * so a prompt that happens to hold an id inside a sentence is not.
 */
const ID_SHAPE = new RegExp(
  `^(${Object.values(ID_PREFIXES).join('|')})_[${ID_ALPHABET}]{${String(ID_RANDOM_LENGTH)}}$`,
);

/** The one check of what an agent may not reach, and the one fold of the studio's state into one side's view. */
export interface AnonymousScope {
  /**
   * True when `value` is a project, thread, turn, job, frame, asset or workspace id of the anonymous session, or an absolute
   * path inside its folder (a file import must not copy the session's pictures out): a call of a client that is not the user's
   * runs on a {@link AnonymousScope.standIn} for it. A value that is no id and no such path, or names nothing, is not hidden
   * (the call fails the way it always does).
   */
  hidden(value: string): boolean;
  /**
   * A value that names nothing, in the place of the {@link AnonymousScope.hidden} `value`: an id of the same kind with random
   * characters, or a path of the same depth and file name under a folder of the session's folder that does not exist. A call
   * that runs on it answers as one on a value that never existed.
   */
  standIn(value: string): string;
  /**
   * The side an id belongs to (its project's workspace, never the screen's); `undefined` for a value that is no id or names
   * nothing, so the call fails the way it always does.
   */
  sideOf(value: string): Side | undefined;
  /**
   * Whether a helper call on the lane belongs to the session: its project is in the anonymous workspace, or is gone (a call
   * that outlived its session's purge: deny by default). A call made outside a project (a load) is not.
   */
  hiddenTask(task: Pick<LlmTask, 'projectId'>): boolean;
  /**
   * What `side` reads of the studio: its own queue, memory and events in full, the other side's as one opaque row, with
   * no id, prompt, model, LoRA or name. An agent's view (`agent`) is the normal side's with no `other` at all.
   */
  viewFor(side: Side, agent?: boolean): SideView;
  /**
   * Notes that the job `jobId` uses the memory part `key` now: the side of that job is the part's last user, and the other side
   * reads its name withheld until it uses the part itself. A session's note outlives its end: the part it loaded stays in memory,
   * and its name would tell the normal side which model the session ran (the note holds only the key and the side).
   */
  noteUse(key: MemoryPartKey, jobId: JobId): void;
  /** Notes that `side` loaded the memory part `key` itself (`memory.load`): a load is a use, as a job's is. */
  noteLoad(key: MemoryPartKey, side: Side): void;
  /**
   * The models a side's window chose (its `memory.status` `models`, its loads): the memory tracks both lists, and each side reads
   * only its own (agents the normal one). The session's lives in memory only and is empty once the session has ended.
   */
  chosen(side: Side): Set<ModelId>;
  /**
   * Gives the scope the lane's helper calls, so a memory part held by a call can be placed (the scope is built before the
   * lane). Until it is called, every part held by a helper call counts as the session's.
   */
  bindLane(tasks: () => readonly LlmTask[]): void;
  /**
   * Notes each side's waiting jobs as they are at the publication of the `queue.status` event `eventId`: a replay of the event
   * reads them, never the counts of the moment it is read (a session job that has ended since would show as the other side's).
   */
  noteQueue(eventId: number): void;
}

/**
 * Each side's chosen models (`AnonymousScope.chosen`): the normal side's, and the session's kept with the session it belongs to,
 * so a list of an ended session is dropped even when a new session has started since.
 */
const chosenLists = (workspaces: Pick<Stores['workspaces'], 'list'>) => {
  const normal = new Set<ModelId>();
  let session: { workspaces: string; models: Set<ModelId> } | undefined;
  return (side: Side): Set<ModelId> => {
    if (side === 'normal') {
      return normal;
    }
    const live = [...anonymousWorkspaceIds(workspaces.list())].join(',');
    if (session?.workspaces !== live) {
      session = { workspaces: live, models: new Set() };
    }
    return session.models;
  };
};

/** What {@link makeAnonymousScope} reads. */
type ScopeStores = Pick<
  Stores,
  'workspaces' | 'projects' | 'threads' | 'turns' | 'jobs' | 'frames' | 'assets'
>;

/** The project an id belongs to (a project's own id included); undefined for an id that names nothing. */
const projectOf = (stores: ScopeStores, id: string): ProjectId | undefined => {
  switch (id.slice(0, id.indexOf('_'))) {
    case ID_PREFIXES.project:
      return id as ProjectId;
    case ID_PREFIXES.thread:
      return stores.threads.findById(id as ThreadId)?.projectId;
    case ID_PREFIXES.turn:
      return stores.turns.findById(id as TurnId)?.projectId;
    case ID_PREFIXES.job:
      return stores.jobs.findById(id as JobId)?.projectId;
    case ID_PREFIXES.frame:
      return stores.frames.findById(id as FrameId)?.projectId;
    case ID_PREFIXES.asset:
      return stores.assets.findById(id as AssetId)?.projectId;
    default:
      return undefined;
  }
};

/** The random part of an id (the contracts' alphabet and length): a name no row, folder or file has. */
const randomPart = (): string =>
  Array.from({ length: ID_RANDOM_LENGTH }, () =>
    ID_ALPHABET.charAt(randomInt(ID_ALPHABET.length)),
  ).join('');

/** {@link AnonymousScope.standIn}: an id of the same kind, or a path under a folder of `folder` that does not exist. */
const standInFor = (folder: string, value: string): string =>
  ID_SHAPE.test(value)
    ? `${value.slice(0, value.indexOf('_'))}_${randomPart()}`
    : join(folder, randomPart(), ...relative(folder, resolve(value)).split(sep).slice(1));

/** Whether `value` is an absolute path inside `folder` (any spelling: case, slashes, `..` segments). */
const insideFolder = (folder: string, value: string): boolean => {
  const away = isAbsolute(value) ? relative(folder, resolve(value)) : '..';
  return !away.startsWith('..') && !isAbsolute(away);
};

/**
 * Builds the scope over the stores and the data folder (whose anonymous folder holds the session's files): every answer is
 * one or two indexed reads, made at the moment of the call.
 */
export const makeAnonymousScope = (stores: ScopeStores, dataDir: string): AnonymousScope => {
  const { workspaces, projects } = stores;
  const sessionFolder = resolve(dataDir, ANONYMOUS_FOLDER);
  let laneTasks: () => readonly LlmTask[] = () => [];
  /** The last user of each memory part: its key and the side of the job that used it. */
  const lastUse = new Map<MemoryPartKey, Side>();
  const anonymousWorkspace = (id: string): boolean =>
    anonymousWorkspaceIds(workspaces.list()).has(id as WorkspaceId);
  const workspaceSide = (id: WorkspaceId): Side | undefined => {
    const kind = workspaces.list().find((workspace) => workspace.id === id)?.kind;
    return kind === undefined ? undefined : kind === 'anonymous' ? 'session' : 'normal';
  };
  const hidden = (value: string): boolean => {
    if (!ID_SHAPE.test(value)) {
      return insideFolder(sessionFolder, value);
    }
    if (value.startsWith(`${ID_PREFIXES.workspace}_`)) {
      return anonymousWorkspace(value);
    }
    const projectId = projectOf(stores, value);
    const project = projectId === undefined ? undefined : projects.findById(projectId);
    return project !== undefined && anonymousWorkspace(project.workspaceId);
  };
  const sideOf = (value: string): Side | undefined => {
    if (!ID_SHAPE.test(value)) {
      return undefined;
    }
    if (value.startsWith(`${ID_PREFIXES.workspace}_`)) {
      return workspaceSide(value as WorkspaceId);
    }
    const projectId = projectOf(stores, value);
    const project = projectId === undefined ? undefined : projects.findById(projectId);
    return project === undefined ? undefined : workspaceSide(project.workspaceId);
  };
  const standIn = (value: string): string => {
    const made = standInFor(sessionFolder, value);
    // a stand-in that happens to name a row would let the call act on it: drawn again
    return sideOf(made) === undefined ? made : standIn(value);
  };
  const hiddenTask = (task: Pick<LlmTask, 'projectId'>): boolean =>
    task.projectId !== undefined &&
    (projects.findById(task.projectId) === undefined || hidden(task.projectId));
  /** A row's side for a view: the session's unless its project is found in a normal workspace (deny by default). */
  const rowSide = (id: string): Side => (sideOf(id) === 'normal' ? 'normal' : 'session');
  const counts = jobCounts(stores.jobs);
  const chosen = chosenLists(workspaces);
  const resolver: SideResolver = {
    chosen,
    job: rowSide,
    turn: rowSide,
    task: (task) => (hiddenTask(task) ? 'session' : 'normal'),
    workspace: workspaceSide,
    count: counts.count,
    progress: (id) => {
      const { step, steps } = stores.jobs.findById(id)?.progress ?? {};
      return step === undefined || steps === undefined ? null : Math.min(1, step / steps);
    },
    lastUse: (key) => lastUse.get(key),
    lane: () => laneTasks(),
  };
  return {
    hidden,
    standIn,
    sideOf,
    hiddenTask,
    viewFor: (side, agent = false): SideView => makeSideView(resolver, side, agent),
    noteUse: (key, jobId) => {
      lastUse.set(key, rowSide(jobId));
    },
    noteLoad: (key, side) => {
      lastUse.set(key, side);
    },
    chosen,
    bindLane: (tasks) => {
      laneTasks = tasks;
    },
    noteQueue: counts.note,
  };
};

/** Each side's waiting jobs by state: the normal workspaces' own, and the session's (all of them less those). */
type SideCounts = Readonly<Record<Side, ReadonlyMap<JobState, number>>>;

/**
 * Each side's waiting jobs ({@link SideResolver.count}): now, or as they were at the publication of the `queue.status` event
 * `at` when it was noted ({@link AnonymousScope.noteQueue}); at most as many notes as the bus keeps events.
 */
const jobCounts = (jobs: Pick<Stores['jobs'], 'list'>) => {
  const noted = new Map<number, SideCounts>();
  const byState = (list: readonly { state: JobState }[]): Map<JobState, number> =>
    new Map(
      WAITING_STATES.map((state) => [state, list.filter((job) => job.state === state).length]),
    );
  const now = (): SideCounts => {
    const all = byState(jobs.list({ states: [...WAITING_STATES] }));
    const normal = byState(jobs.list({ states: [...WAITING_STATES], normalOnly: true }));
    const session = new Map(
      WAITING_STATES.map((state) => [state, (all.get(state) ?? 0) - (normal.get(state) ?? 0)]),
    );
    return { normal, session };
  };
  return {
    count: (side: Side, state: JobState, at?: number): number =>
      ((at === undefined ? undefined : noted.get(at)) ?? now())[side].get(state) ?? 0,
    note: (eventId: number): void => {
      noted.set(eventId, now());
      const oldest = noted.keys().next();
      if (noted.size > EVENT_RETENTION && oldest.done !== true) {
        noted.delete(oldest.value);
      }
    },
  };
};

/**
 * The first string in `input` (an array or an object of any depth) that {@link AnonymousScope.hidden} names, or undefined.
 * Objects other than plain ones (an uploaded `File`) are not opened.
 */
export const firstHiddenId = (
  input: unknown,
  scope: Pick<AnonymousScope, 'hidden'>,
): string | undefined => {
  if (typeof input === 'string') {
    return scope.hidden(input) ? input : undefined;
  }
  if (Array.isArray(input)) {
    return input.map((item: unknown) => firstHiddenId(item, scope)).find((id) => id !== undefined);
  }
  if (
    typeof input === 'object' &&
    input !== null &&
    Object.getPrototypeOf(input) === Object.prototype
  ) {
    return Object.values(input)
      .map((item: unknown) => firstHiddenId(item, scope))
      .find((id) => id !== undefined);
  }
  return undefined;
};

/**
 * `value` with `change` applied to every string in it, keys included: an array or an object of any depth is copied, a string
 * is changed, anything else (a number, an uploaded `File`, a stream) is returned as it is.
 */
export const mapStrings = (value: unknown, change: (text: string) => string): unknown => {
  if (typeof value === 'string') {
    return change(value);
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => mapStrings(item, change));
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [change(key), mapStrings(item, change)]),
    );
  }
  return value;
};
