import type { SplitStores } from './split-stores.ts';
import type { FrameId, ProjectId, ThreadId, TurnId, WorkspaceId } from '@onart/contracts';

/** What a list filter may name to point at one database: a project, a thread, a turn or a workspace. */
export interface ListScope {
  readonly projectId?: ProjectId | undefined;
  readonly threadId?: ThreadId | undefined;
  readonly turnId?: TurnId | undefined;
  readonly workspaceId?: WorkspaceId | undefined;
  /** Only normal workspaces' rows: the session's database holds none. */
  readonly normalOnly?: boolean | undefined;
  /** Only the anonymous session's rows: its database alone, none while the session has no database. */
  readonly anonymousOnly?: boolean | undefined;
}

/**
 * Where a call goes, between `studio.db` and the anonymous session's database. Routing is by
 * presence: a lookup asks the session's database first, and an id it does not hold is the studio's; an insert goes where its
 * project lives; a list that names no project, thread, turn or workspace is asked of both. While the session has no
 * database (`session()` is undefined) every call is the studio's and costs no extra read.
 */
export interface Routing {
  readonly studio: SplitStores;
  /** The session's stores while its database is open. */
  readonly session: () => SplitStores | undefined;
  /** The open stores: the studio's, then the session's. */
  every(): SplitStores[];
  /** The first answer of the session's stores, else the studio's. */
  first<T>(read: (stores: SplitStores) => T | undefined): T | undefined;
  /** The stores that hold the project: a project closed for its deletion keeps the stores it was closed in. */
  ofProject(id: ProjectId): SplitStores;
  /** The stores that hold the workspace: the session's only for its anonymous workspace (its «Основний» is a migration's seed). */
  ofWorkspace(id: WorkspaceId): SplitStores;
  ofThread(id: ThreadId): SplitStores;
  ofTurn(id: TurnId): SplitStores;
  ofFrame(id: FrameId): SplitStores;
  /** The stores a list with `scope` is asked of: the one holding what it names, else both (the studio's for `normalOnly`). */
  scoped(scope: ListScope): SplitStores[];
  /** Remembers that the project was closed in `stores` (`projects.close`), until {@link Routing.release}. */
  hold(id: ProjectId, stores: SplitStores): void;
  /** Forgets {@link Routing.hold}. */
  release(id: ProjectId): void;
}

/** Builds the routing over the studio's stores and the session's (a getter: its database is a new one at each session). */
export const makeRouting = (
  studio: SplitStores,
  session: () => SplitStores | undefined,
): Routing => {
  const closed = new Map<ProjectId, SplitStores>();
  const every = (): SplitStores[] => {
    const live = session();
    return live === undefined ? [studio] : [studio, live];
  };
  const first = <T>(read: (stores: SplitStores) => T | undefined): T | undefined => {
    const live = session();
    return (live === undefined ? undefined : read(live)) ?? read(studio);
  };
  const where = (held: (stores: SplitStores) => unknown): SplitStores => {
    const live = session();
    return live !== undefined && held(live) !== undefined ? live : studio;
  };
  const ofProject = (id: ProjectId): SplitStores => {
    const kept = closed.get(id);
    return kept !== undefined && (kept === studio || kept === session())
      ? kept
      : where((stores) => stores.projects.findById(id));
  };
  const ofWorkspace = (id: WorkspaceId): SplitStores =>
    where((stores) => (stores.workspaces.findById(id)?.kind === 'anonymous' ? true : undefined));
  const ofThread = (id: ThreadId): SplitStores => where((stores) => stores.threads.findById(id));
  const ofTurn = (id: TurnId): SplitStores => where((stores) => stores.turns.findById(id));
  return {
    studio,
    session,
    every,
    first,
    ofProject,
    ofWorkspace,
    ofThread,
    ofTurn,
    ofFrame: (id) => where((stores) => stores.frames.findById(id)),
    scoped: (scope) => {
      if (scope.projectId !== undefined) {
        return [ofProject(scope.projectId)];
      }
      if (scope.threadId !== undefined) {
        return [ofThread(scope.threadId)];
      }
      if (scope.turnId !== undefined) {
        return [ofTurn(scope.turnId)];
      }
      if (scope.workspaceId !== undefined) {
        return [ofWorkspace(scope.workspaceId)];
      }
      if (scope.anonymousOnly === true) {
        const live = session();
        return live === undefined ? [] : [live];
      }
      return scope.normalOnly === true ? [studio] : every();
    },
    hold: (id, stores) => {
      closed.set(id, stores);
    },
    release: (id) => {
      closed.delete(id);
    },
  };
};

/**
 * Two ordered lists as one: each keeps its own order, and the heads are compared by `before` (true when `a` comes first;
 * on a tie the first list's goes first). The merge of a list asked of both databases, in the repository's own order.
 */
export const mergeLists = <T extends object>(
  lists: readonly (readonly T[])[],
  before: (a: T, b: T) => boolean,
): T[] =>
  lists.reduce<T[]>((merged, list) => {
    const out: T[] = [];
    let left = 0;
    let right = 0;
    while (left < merged.length && right < list.length) {
      const a = merged[left];
      const b = list[right];
      if (a === undefined || b === undefined) {
        break;
      }
      if (before(a, b)) {
        out.push(a);
        left += 1;
      } else {
        out.push(b);
        right += 1;
      }
    }
    return [...out, ...merged.slice(left), ...list.slice(right)];
  }, []);
