// The projects module's fakes: in-memory projects and their activity, and the gallery's file fixtures.

import { AppError, MAIN_WORKSPACE_ID } from '@onart/contracts';

import { tombstoneSlug, TRASH_FOLDER } from '../domain/project.ts';
import { projectNotFound } from '../application/require-project.ts';
import { conflictRefusal } from '../../system/index.ts';

import type {
  ProjectActivity,
  ProjectRepository,
  SessionDatabase,
  SessionFolders,
  SessionKey,
  SessionTraces,
  Tombstone,
  WorkspaceRepository,
} from '../application/ports.ts';
import type { Placed } from '../../system/index.ts';
import type { Project, ProjectId, StudioEvent, Workspace, WorkspaceId } from '@onart/contracts';

/** The place deps of `makeAddProject` for a test: the gallery `E:\gallery` and no folder that holds anything. */
export const MEMORY_PLACE = {
  gallery: () => 'E:\\gallery',
  occupied: (): boolean => false,
};

/** Replaces the row at `index` with a copy that has `patch` applied. */
const change = <T>(rows: T[], index: number, patch: Partial<T>): void => {
  const row = rows[index];
  if (row !== undefined) {
    rows[index] = { ...row, ...patch };
  }
};

/** The index of the project `id` in `rows`. @throws {AppError} `NOT_FOUND` for an unknown one. */
const indexIn = (rows: readonly Project[], id: ProjectId): number => {
  const index = rows.findIndex((row) => row.id === id);
  if (index < 0) {
    throw projectNotFound(id);
  }
  return index;
};

/** The place one above the highest of `held` (first) or one below the lowest (last); a workspace with none starts at 1 / -1. */
const edgeAfter = (held: readonly number[], end: 'first' | 'last'): number => {
  const none = held.length === 0;
  return end === 'first' ? (none ? 0 : Math.max(...held)) + 1 : (none ? 0 : Math.min(...held)) - 1;
};

/** The fake's reads of the tombstones among `rows` (the ids in `buried`), and the move of those of one workspace to another. */
const tombstonesOver = (
  rows: Project[],
  buried: ReadonlySet<ProjectId>,
  buriedAt: ReadonlyMap<ProjectId, string>,
  options: { readonly trashed?: ((id: ProjectId) => number) | undefined },
): Pick<ProjectRepository, 'findTombstone' | 'listTombstones' | 'moveTombstones'> => ({
  findTombstone: (id) => rows.find((row) => row.id === id && buried.has(row.id)),
  listTombstones: (): Tombstone[] =>
    rows
      .filter((row) => buried.has(row.id))
      .map((project) => ({
        project,
        trashed: options.trashed?.(project.id) ?? 0,
        deletedAt: buriedAt.get(project.id) ?? '',
      })),
  moveTombstones: (from, to) => {
    const moving = rows.filter((row) => buried.has(row.id) && row.workspaceId === from);
    for (const row of moving) {
      change(rows, rows.indexOf(row), { workspaceId: to });
    }
    return moving.length;
  },
});

/** The fake's burials: `bury` marks a row, `softBury` also remembers its slug so that `unbury` can give it back. */
const softTombstonesOver = (
  rows: Project[],
  buried: Set<ProjectId>,
  buriedAt: Map<ProjectId, string>,
  closed: Set<ProjectId>,
): Pick<ProjectRepository, 'bury' | 'softBury' | 'findSoftTombstone' | 'unbury'> => {
  /** The slug each soft tombstone had. */
  const soft = new Map<ProjectId, string>();
  return {
    bury: (id, at) => {
      change(rows, indexIn(rows, id), { slug: tombstoneSlug(id) });
      buried.add(id);
      buriedAt.set(id, at);
      closed.delete(id);
    },
    softBury: (id, at) => {
      const index = indexIn(rows, id);
      const row = rows[index];
      if (row === undefined || buried.has(id)) {
        throw projectNotFound(id);
      }
      soft.set(id, row.slug);
      change(rows, index, { slug: tombstoneSlug(id) });
      buried.add(id);
      buriedAt.set(id, at);
      closed.delete(id);
    },
    findSoftTombstone: (id) => {
      const slug = soft.get(id);
      const row = rows.find((one) => one.id === id && buried.has(id));
      return slug === undefined || row === undefined ? undefined : { ...row, slug };
    },
    unbury: (id, slug) => {
      if (!soft.has(id)) {
        throw projectNotFound(id);
      }
      if (rows.some((row) => row.slug === slug)) {
        throw new AppError('CONFLICT', `A project "${slug}" already exists`);
      }
      change(rows, indexIn(rows, id), { slug });
      soft.delete(id);
      buried.delete(id);
      buriedAt.delete(id);
    },
  };
};

/** An in-memory `ProjectRepository`; `rows` is what it keeps, in insert order (closed projects and tombstones included). */
interface MemoryProjects extends ProjectRepository {
  readonly rows: Project[];
  /** The ids hidden by `close`, until `reopen` or `remove`. */
  readonly closed: Set<ProjectId>;
  /** The places in the user's own order, by project (what the SQLite table keeps in `position`). */
  readonly places: Map<ProjectId, number>;
  /** The tombstones' ids (`bury`), hidden from the lookups until `remove`. */
  readonly buried: Set<ProjectId>;
}

/** What a `MemoryProjects` reads of the frames: how many trashed frames a tombstone holds (none when absent). */
interface MemoryProjectsOptions {
  readonly trashed?: ((id: ProjectId) => number) | undefined;
}

/**
 * Builds an empty `MemoryProjects` that refuses a taken slug or id like SQLite does. `bury` only marks the row: the fake
 * frames are another fake's.
 */
export const makeMemoryProjects = (options: MemoryProjectsOptions = {}): MemoryProjects => {
  const rows: Project[] = [];
  const closed = new Set<ProjectId>();
  const places = new Map<ProjectId, number>();
  const buried = new Set<ProjectId>();
  /** When each tombstone was made (`bury`'s and `softBury`'s `at`). */
  const buriedAt = new Map<ProjectId, string>();
  /** One above the highest place of the workspace's live projects (a tombstone holds none), or one below the lowest, as the SQL statements take them. */
  const edge = (workspaceId: WorkspaceId, end: 'first' | 'last'): number =>
    edgeAfter(
      rows
        .filter((row) => row.workspaceId === workspaceId && !buried.has(row.id))
        .map((row) => places.get(row.id) ?? 0),
      end,
    );
  const seen = (row: Project): boolean => !closed.has(row.id) && !buried.has(row.id);
  const indexOf = (id: ProjectId): number => indexIn(rows, id);
  return {
    rows,
    closed,
    places,
    buried,
    ...softTombstonesOver(rows, buried, buriedAt, closed),
    ...tombstonesOver(rows, buried, buriedAt, options),
    list: () => rows.filter(seen),
    positions: () => new Map(rows.filter(seen).map((row) => [row.id, places.get(row.id) ?? 0])),
    setPositions: (written: readonly Placed<ProjectId>[]) => {
      for (const place of written) {
        indexOf(place.id);
        places.set(place.id, place.position);
      }
    },
    findById: (id) => rows.find((row) => row.id === id && seen(row)),
    findBySlug: (slug) => rows.find((row) => row.slug === slug && seen(row)),
    insert: (project) => {
      if (rows.some((row) => row.id === project.id || row.slug === project.slug)) {
        throw new AppError('CONFLICT', `A project "${project.slug}" already exists`);
      }
      places.set(project.id, edge(project.workspaceId, 'first'));
      rows.push(project);
    },
    rename: (id, name) => {
      change(rows, indexOf(id), { name });
    },
    pin: (id, at) => {
      const index = indexOf(id);
      const row = rows[index];
      if (row === undefined) {
        return;
      }
      places.set(id, edge(row.workspaceId, at === null ? 'first' : 'last'));
      const next: Project = { ...row, pinnedAt: at ?? undefined };
      if (at === null) {
        delete next.pinnedAt;
      }
      rows[index] = next;
    },
    setWorkspace: (id, workspaceId) => {
      const index = indexOf(id);
      places.set(id, edge(workspaceId, 'first'));
      change(rows, index, { workspaceId });
    },
    close: (id) => {
      indexOf(id);
      closed.add(id);
    },
    reopen: (id) => {
      closed.delete(id);
    },
    remove: (id) => {
      rows.splice(indexOf(id), 1);
      places.delete(id);
      closed.delete(id);
      buried.delete(id);
      buriedAt.delete(id);
    },
  };
};

/** The name the fake gives the main workspace (test data; the real one is seeded by the first migration). */
export const MEMORY_MAIN_NAME = 'Main';

/** An in-memory `WorkspaceRepository`; `rows` is what it keeps. */
interface MemoryWorkspaces extends WorkspaceRepository {
  readonly rows: Workspace[];
}

/** Builds a `MemoryWorkspaces` holding the main workspace (`MAIN_WORKSPACE_ID`, named `MEMORY_MAIN_NAME`, normal, position 0) like a migrated database, plus `more`; it lists the highest position first. */
export const makeMemoryWorkspaces = (more: readonly Workspace[] = []): MemoryWorkspaces => {
  const rows: Workspace[] = [
    {
      id: MAIN_WORKSPACE_ID,
      name: MEMORY_MAIN_NAME,
      kind: 'normal',
      position: 0,
      createdAt: '2026-10-01T00:00:00.000Z',
      icon: null,
      color: null,
      folder: null,
      storageRoot: null,
    },
    ...more,
  ];
  const indexOf = (id: WorkspaceId): number => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) {
      throw new AppError('NOT_FOUND', `No workspace ${id}`, { details: { id } });
    }
    return index;
  };
  return {
    rows,
    // highest position first, as the user's own order runs
    list: () => [...rows].sort((a, b) => b.position - a.position),
    setPositions: (places) => {
      for (const place of places) {
        change(rows, indexOf(place.id), { position: place.position });
      }
    },
    findById: (id) => rows.find((row) => row.id === id),
    insert: (workspace) => {
      rows.push(workspace);
    },
    rename: (id, name) => {
      change(rows, indexOf(id), { name });
    },
    setLook: (id, look) => {
      change(rows, indexOf(id), look);
    },
    setFolder: (id, folder) => {
      change(rows, indexOf(id), { folder });
    },
    setStorage: (id, storageRoot) => {
      change(rows, indexOf(id), { storageRoot });
    },
    remove: (id) => {
      rows.splice(indexOf(id), 1);
    },
  };
};

/**
 * A `ProjectActivity` that answers `map` (what the test says each project did); `activeFrames` reads its `frames`,
 * `trashedFrames` reads `trashed`.
 */
export const makeMemoryActivity = (
  map: ReadonlyMap<ProjectId, { activeAt?: string; frames: number }> = new Map(),
  trashed: ReadonlyMap<ProjectId, number> = new Map(),
): ProjectActivity => ({
  read: () => map,
  activeFrames: (projectId) => map.get(projectId)?.frames ?? 0,
  trashedFrames: (projectId) => trashed.get(projectId) ?? 0,
});

/**
 * An in-memory `SessionFolders`: `entries` are the names under `<data>\anonymous` (a test adds a crash leftover there); while
 * `held` is true `removeAll` fails the way a file another program holds makes it fail.
 */
interface MemorySessionFolders extends SessionFolders {
  readonly entries: Set<string>;
  held: boolean;
}

/** Builds a `MemorySessionFolders` over `E:\data\anonymous`. */
export const makeMemorySessionFolders = (): MemorySessionFolders => {
  const entries = new Set<string>();
  const folders: MemorySessionFolders = {
    entries,
    held: false,
    framesRoot: (workspaceId) => {
      entries.add(workspaceId);
      return `E:\\data\\anonymous\\${workspaceId}\\frames`;
    },
    previewsRoot: (workspaceId) => `E:\\data\\anonymous\\${workspaceId}\\previews`,
    dragRoot: (workspaceId) => `E:\\data\\anonymous\\${workspaceId}\\drag`,
    trashRoot: (workspaceId) => `E:\\data\\anonymous\\${workspaceId}\\${TRASH_FOLDER}`,
    removeAll: () =>
      Promise.try(() => {
        if (folders.held) {
          throw new Error('EBUSY: a file of the session is held');
        }
        const removed = entries.size;
        entries.clear();
        return removed;
      }),
  };
  return folders;
};

/** Builds a closed `SessionDatabase` that only remembers whether it is open (the fakes keep their rows in memory anyway). */
export const makeMemorySessionDatabase = (): SessionDatabase => {
  let isOpen = false;
  return {
    get isOpen() {
      return isOpen;
    },
    open: () => {
      isOpen = true;
    },
    close: () => {
      isOpen = false;
    },
  };
};

/** The first bytes of what the fake key seals (the real one's are a magic and a version). */
const FAKE_SEAL_HEADER = [0x53, 0x45, 0x41, 0x4c] as const;

/**
 * A `SessionKey` that really hides its bytes (each is shifted by a per-open amount behind a header, so a test can scan the
 * fake disk for a plain marker) and refuses what another open or a changed header sealed. Not crypto: the infra tests use
 * the real one. `opened` counts the opens.
 */
interface MemorySessionKey extends SessionKey {
  readonly opened: number;
}

/** Builds a closed `MemorySessionKey`. */
export const makeMemorySessionKey = (): MemorySessionKey => {
  let opened = 0;
  let shift: number | undefined;
  const need = (): number => {
    if (shift === undefined) {
      throw conflictRefusal('anonymous', 'No anonymous session is open: its pictures stay sealed');
    }
    return shift;
  };
  return {
    get opened() {
      return opened;
    },
    get isOpen() {
      return shift !== undefined;
    },
    open: () => {
      if (shift === undefined) {
        opened += 1;
        shift = 7 + opened;
      }
    },
    close: () => {
      shift = undefined;
    },
    seal: (plain) => {
      const by = need();
      return Uint8Array.from([...FAKE_SEAL_HEADER, by, ...plain.map((byte) => (byte + by) & 0xff)]);
    },
    unseal: (sealed) => {
      const by = need();
      const head = FAKE_SEAL_HEADER.length;
      if (!FAKE_SEAL_HEADER.every((byte, index) => sealed[index] === byte) || sealed[head] !== by) {
        throw new AppError('INTERNAL', 'The sealed bytes are not of this key');
      }
      return sealed.slice(head + 1).map((byte) => (byte - by) & 0xff);
    },
  };
};

/** An in-memory `SessionTraces` over `events` (a memory bus's list); `checkpoints` counts the checkpoints. */
interface MemorySessionTraces extends SessionTraces {
  readonly checkpoints: number;
}

/** Builds a `MemorySessionTraces` that forgets from `events` (a memory bus's list) in place. */
export const makeMemorySessionTraces = (events: StudioEvent[]): MemorySessionTraces => {
  let checkpoints = 0;
  return {
    get checkpoints() {
      return checkpoints;
    },
    forgetEvents: (workspaceId) => {
      const kept = events.filter((event) => event.workspaceId !== workspaceId);
      const removed = events.length - kept.length;
      events.splice(0, events.length, ...kept);
      return removed;
    },
    checkpoint: () =>
      Promise.try(() => {
        checkpoints += 1;
      }),
  };
};

export {
  makeMemoryGalleryFiles,
  makeMemoryGalleryQueue,
  makeMemoryGalleryStore,
} from './gallery.ts';
