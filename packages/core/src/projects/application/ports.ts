import type { FreeSpace } from '../../folders/index.ts';
import type { Placed } from '../../system/index.ts';
import type { FramePaths, GalleryRebase } from '../domain/gallery-paths.ts';
import type { Project, ProjectId, Workspace, WorkspaceId } from '@onart/contracts';

/**
 * Where projects are kept (infra: SQLite). Synchronous on purpose: the studio has one
 * writer, so a use case's check and insert cannot interleave with another call's.
 */
export interface ProjectRepository {
  /** Every project, oldest first (the user's own order is `positions`). */
  list(): Project[];
  /**
   * Every open project's place in the user's own order: per workspace, higher first. The panel sorts the
   * pinned ones above the rest and each block by this.
   */
  positions(): ReadonlyMap<ProjectId, number>;
  /** Writes places (`projects.order`). Synchronous with the `positions` read before it: nothing interleaves. */
  setPositions(places: readonly Placed<ProjectId>[]): void;
  findById(id: ProjectId): Project | undefined;
  findBySlug(slug: string): Project | undefined;
  /**
   * Stores a new project first in its workspace's order (the position is taken inside the statement, one above the highest).
   * @throws {AppError} `CONFLICT` when the slug or id is taken.
   */
  insert(project: Project): void;
  /** Sets the name. @throws {AppError} `NOT_FOUND` when no project has this id (a closed one included). */
  rename(id: ProjectId, name: string): void;
  /**
   * Pins (`at` = the pin's time) or unpins (`null`) a project; `findById` shows it as `pinnedAt`. A pin puts it last in the
   * order, an unpin first (so it is first under the pinned ones); the position is taken inside the statement.
   * @throws {AppError} `NOT_FOUND` when no project has this id (a closed one included).
   */
  pin(id: ProjectId, at: string | null): void;
  /**
   * Moves a project to another workspace (the row only; its files stay), first in the target's order.
   * @throws {AppError} `NOT_FOUND` when no project has this id (a closed one included).
   */
  setWorkspace(id: ProjectId, workspaceId: WorkspaceId): void;
  /**
   * Hides a project being deleted: from now on `list`, `findById` and `findBySlug` do not see it, so every writer that
   * looks a project up answers `NOT_FOUND`. In memory only: a restart (or `reopen`) shows it again.
   */
  close(id: ProjectId): void;
  /** Shows a closed project again (its deletion failed). */
  reopen(id: ProjectId): void;
  /**
   * Deletes the project's row and every row that belongs to it (pick journal, jobs, frames, assets, turns, threads)
   * in one transaction; rows of other projects never. Files are the caller's. The project stays closed until the
   * transaction commits, then it is gone.
   * @throws {AppError} `INTERNAL` when a row cannot be deleted (nothing was changed).
   */
  remove(id: ProjectId): void;
  /**
   * Makes a deleted project a tombstone, in one transaction: its active and purged frames, their journal
   * rows, its jobs (but those of its trashed frames), its assets and the turns no trashed frame names go; the row stays with
   * `deleted_at` = `at` and the slug `tombstoneSlug(id)`, with its threads, the trashed frames and their turns. From then on
   * `list`, `findById` and `findBySlug` never see it; `findTombstone` does. Files are the caller's.
   * @throws {AppError} `INTERNAL` when a row cannot be changed (nothing was changed).
   */
  bury(id: ProjectId, at: string): void;
  /**
   * Makes a project sent to the trash a soft tombstone, in one statement: only `deleted_at` (= `at`) and the slug
   * (`tombstoneSlug(id)`, the slug it had is kept for `unbury`) change. Unlike `bury` nothing else goes (frames, assets, jobs,
   * turns, threads and its place in the order stay), because the project can come back. The caller has closed it; the close ends.
   * @throws {AppError} `NOT_FOUND` when no live project has this id.
   */
  softBury(id: ProjectId, at: string): void;
  /**
   * A soft tombstone (made by `softBury`), with the slug it had before; `undefined` for a live or unknown project and for a
   * tombstone `bury` made.
   */
  findSoftTombstone(id: ProjectId): Project | undefined;
  /**
   * Brings a soft tombstone back as a live project under `slug`, in the place it had (its frames and rows were never touched).
   * @throws {AppError} `NOT_FOUND` when no soft tombstone has this id; `CONFLICT` when `slug` is taken.
   */
  unbury(id: ProjectId, slug: string): void;
  /** A tombstone (a deleted project whose trashed frames wait); `undefined` for a live or unknown project. */
  findTombstone(id: ProjectId): Project | undefined;
  /** Every tombstone, oldest first, with how many trashed frames it still holds. */
  listTombstones(): Tombstone[];
  /**
   * Moves every tombstone of the workspace `from` into `to` in one statement (a workspace delete that keeps the trash: the
   * trashed frames of its deleted projects show in `to`'s «Кошик»); a live project never moves, and a tombstone holds no
   * place in the order. Returns how many tombstones moved.
   */
  moveTombstones(from: WorkspaceId, to: WorkspaceId): number;
}

/** A deleted project kept for its trashed frames and how many of them are left. */
export interface Tombstone {
  readonly project: Project;
  readonly trashed: number;
  /** When it was deleted (an ISO time): a soft tombstone without frames is kept this long for its undo. */
  readonly deletedAt: string;
}

/** Where workspaces are kept (infra: SQLite). Synchronous like the other repositories: one writer. */
export interface WorkspaceRepository {
  /** Every workspace in the user's own order: the highest position first (then oldest first). */
  list(): Workspace[];
  /** Writes places (`workspaces.order`). Synchronous with the `list` read before it: nothing interleaves. @throws {AppError} `NOT_FOUND` when a place names an unknown workspace. */
  setPositions(places: readonly Placed<WorkspaceId>[]): void;
  findById(id: WorkspaceId): Workspace | undefined;
  insert(workspace: Workspace): void;
  /** @throws {AppError} `NOT_FOUND` when no workspace has this id. */
  rename(id: WorkspaceId, name: string): void;
  /** Stores the icon and the colour, both whole (`null` is the default; the use case has merged a partial pick). @throws {AppError} `NOT_FOUND` when no workspace has this id. */
  setLook(id: WorkspaceId, look: Pick<Workspace, 'icon' | 'color'>): void;
  /** Stores the default folder's name, made once. @throws {AppError} `NOT_FOUND` when no workspace has this id. */
  setFolder(id: WorkspaceId, folder: string): void;
  /** Stores the folder the user set as the place of the workspace's new projects, or `null` for the default. @throws {AppError} `NOT_FOUND` when no workspace has this id. */
  setStorage(id: WorkspaceId, root: Workspace['storageRoot']): void;
  /** @throws {AppError} `NOT_FOUND` when no workspace has this id; `INTERNAL` when a project still belongs to it. */
  remove(id: WorkspaceId): void;
}

/** What the anonymous session leaves in the database besides its rows, and how it is wiped (infra: SQLite). */
export interface SessionTraces {
  /** Deletes every stored event of the workspace; returns how many went. */
  forgetEvents(workspaceId: WorkspaceId): number;
  /**
   * Folds the write-ahead log into the database and truncates it (`wal_checkpoint(TRUNCATE)`), so no copy of a deleted row
   * stays in the log; a busy checkpoint is retried a bounded number of times.
   * @throws {AppError} `INTERNAL` when it stays busy.
   */
  checkpoint(): Promise<void>;
}

/**
 * The anonymous session's database (infra: SQLite in the server's memory): the session's workspace, project, frames,
 * prompts, jobs, turns and events live there and nowhere else. `anonymous.start` opens it before the session's first row is
 * written; the purge closes it once the rows are removed, and what it held is gone. While it is closed the repositories
 * refuse a write of a session row rather than put it in `studio.db`.
 */
export interface SessionDatabase {
  /**
   * Whether it is open. While it is closed no session row can live in it: an anonymous workspace the repositories then list
   * is in `studio.db`, left by an older build.
   */
  readonly isOpen: boolean;
  /** Opens the database, empty; a no-op while it is open. */
  open(): void;
  /** Closes it and drops everything in it; a no-op while it is closed. */
  close(): void;
}

/**
 * The key of the anonymous session's pictures (infra: `node:crypto`): 32 random bytes made when the session
 * opens, held in the server's memory alone, never written, logged or sent, and forgotten when it ends. It never leaves infra:
 * core hands bytes in and gets bytes back. A file sealed by one key cannot be opened by the next session's, nor after the
 * session ended.
 */
export interface SessionKey {
  /** Whether a key is held (a session lives). */
  readonly isOpen: boolean;
  /** Makes a fresh key; a no-op while one is held. */
  open(): void;
  /** Forgets the key; a no-op while none is held. What it sealed can never be opened again. */
  close(): void;
  /**
   * The container of `plain`: AES-256-GCM under a fresh IV, behind a magic and a version, with the authentication tag.
   * @throws {AppError} `CONFLICT` (`details.reason: 'anonymous'`) while no key is held.
   */
  seal(plain: Uint8Array): Uint8Array;
  /**
   * The bytes a container holds.
   * @throws {AppError} `CONFLICT` (`details.reason: 'anonymous'`) while no key is held; `INTERNAL` for bytes that are no
   * container of this key (damaged, changed, or sealed by another key).
   */
  unseal(sealed: Uint8Array): Uint8Array;
}

/** The anonymous session's folders under `<dataDir>/anonymous/` (infra: node:fs). */
export interface SessionFolders {
  /** The output root of the session's project «Сеанс»: `<dataDir>/anonymous/<workspaceId>/frames`, a Windows absolute path. */
  framesRoot(workspaceId: WorkspaceId): string;
  /** The session's sealed previews: `<dataDir>/anonymous/<workspaceId>/previews`, beside `frames`, a Windows absolute path. */
  previewsRoot(workspaceId: WorkspaceId): string;
  /**
   * The plain files an OS drag hands out: `<dataDir>/anonymous/<workspaceId>/drag`, a Windows absolute path.
   * It lives until the session's end, which removes the whole session folder, as the start-up purge does after a crash.
   */
  dragRoot(workspaceId: WorkspaceId): string;
  /** The session's trash: `<dataDir>/anonymous/<workspaceId>/_trash`, beside `frames`, a Windows absolute path. */
  trashRoot(workspaceId: WorkspaceId): string;
  /**
   * Removes every entry under `<dataDir>/anonymous/` (a link is unlinked, never followed); returns how many went. An entry
   * whose resolved path is not under that folder, or a folder that is itself a link, is refused.
   * @throws {AppError} `INTERNAL` for a refused entry or an I/O failure.
   */
  removeAll(): Promise<number>;
}

/** What the panel's order and rows need to know about a project besides the project (infra: SQLite). */
export interface ProjectActivity {
  /**
   * Per project: the newest turn's time (`activeAt`, absent when it has no turn) and the count of its tiles
   * in the gallery's default view (every active card, once: its main version). A project it does not list has neither. Synchronous like the repository: one SQL read.
   */
  read(): ReadonlyMap<ProjectId, { activeAt?: string; frames: number }>;
  /** How many active rows the project holds, disliked ones and every version of a card too (what the anonymous session's end deletes); one SQL count. */
  activeFrames(projectId: ProjectId): number;
  /** How many trashed frames the project holds (one SQL count): what a workspace delete finds in its live projects' trash. */
  trashedFrames(projectId: ProjectId): number;
}

/** One file of a project's output root, as a scan saw it. */
export interface GalleryEntry {
  /** Relative to the scanned root, with backslashes (`red-scarf\a_s1.png`). */
  readonly path: string;
  readonly size: number;
  /** Modified time: a file that changed or vanished between two scans shows. */
  readonly mtimeMs: number;
}

/** How a file already in the target compares with what would be written there. */
export type FileMatch = 'absent' | 'same' | 'differs';

/** What copying one file may be asked. */
export interface CopyOptions {
  /** Applied to the file's text before it is written (sidecars: their `files` point to the new place). */
  readonly rewrite?: ((text: string) => string) | undefined;
  /** Aborted by the studio's shutdown: the copy stops and leaves no half file. */
  readonly signal: AbortSignal;
}

/** How hard {@link GalleryFiles.check} looks. */
export interface CheckOptions {
  /** Compare sizes only, no sha256 (a plain file; a rewritten sidecar is small and always hashed). */
  readonly sizeOnly?: boolean | undefined;
}

/**
 * The files side of a gallery move (infra: node:fs). Nothing here ever deletes or changes a
 * file of the old gallery; the only thing removed is the copy's own `.part` temp.
 */
export interface GalleryFiles extends FreeSpace {
  /**
   * Every file under `root`, recursively, sorted by path (empty folders are not listed). A root
   * that does not exist has none.
   * @throws {AppError} `INVALID_INPUT` for a link or other file the studio does not copy.
   */
  scan(root: string, signal?: AbortSignal): Promise<GalleryEntry[]>;
  /** Compares `target` with what copying `source` (through `rewrite`) would write: size, then sha256 (unless `sizeOnly`). */
  check(
    source: string,
    target: string,
    rewrite?: CopyOptions['rewrite'],
    options?: CheckOptions,
  ): Promise<FileMatch>;
  /**
   * Copies `source` to `target` through `<target>.part`, checks the copy by size and sha256 against
   * what it should hold, then renames it into place. A `target` that already holds the same bytes is
   * left alone (`present`: a retry after a failed move).
   * @throws {AppError} `CONFLICT` when `target` holds something else or the copy does not match;
   * `CANCELLED` after an abort; `INTERNAL` for an I/O failure.
   */
  copy(source: string, target: string, options: CopyOptions): Promise<'copied' | 'present'>;
  /**
   * Makes the folder a move copies into, marked as made by Onart, before the first copy; a folder that is there already is left as
   * it is, with no mark. Absent: the copies make their folders as they go.
   */
  makeTarget?(folder: string): Promise<void>;
}

/** What a gallery move rewrites: every project whose output root lies in `from`. */
export interface GalleryRelocation {
  readonly from: string;
  readonly to: string;
  readonly projectIds: readonly ProjectId[];
  /**
   * The gallery's shared trash `<from>\_trash`: every trashed frame whose image or sidecar lies below it is
   * rebased too, whatever its project (a tombstone, a project outside the gallery).
   */
  readonly trash: string;
}

/** What the rewrite touched. */
export interface GalleryRelocated {
  readonly projects: number;
  readonly frames: number;
  readonly assets: number;
}

/** What a whole-database path rewrite touched, and where the frames' sidecars lie now. */
export interface GalleryRewritten extends GalleryRelocated {
  readonly jobs: number;
  /** Every frame's sidecar path after the rewrite (the files may be stale, for the caller to look at). */
  readonly sidecars: readonly string[];
}

export type { FramePaths };

/** The database side of a gallery move (infra: SQLite). */
export interface GalleryStore {
  /**
   * The files of every frame of a project that still has files (active and trashed, never purged), as the rows name them:
   * what `projects.relocate` looks for at the new place and writes into the sidecars.
   */
  framePaths(projectId: ProjectId): readonly FramePaths[];
  /**
   * The paths under `folder` that rows still name: every frame's files (image and sidecar, the places of an unfinished file move
   * too) and every asset's file, whatever the frame's state. What a clear of `folder` must keep.
   */
  namedPaths(folder: string): readonly string[];
  /**
   * Moves `from` to `to` in the output root of each project, in every frame's `files` and in every
   * asset's `path`, in ONE transaction: it all happens or nothing does.
   * @throws {AppError} `INTERNAL` when a row cannot be rewritten (nothing was changed).
   */
  relocate(relocation: GalleryRelocation): GalleryRelocated;
  /**
   * Moves every stored path that `rebase` maps — the output roots of ALL projects, every workspace's own place, the `files` of every
   * frame, every asset's `path` and the paths inside every job's `resolved` and `postprocess` — in ONE
   * transaction (the data dir was renamed and the files already lie in the new place; nothing
   * on disk moves). A path `rebase` leaves (`undefined`) stays as it is.
   * @throws {AppError} `INTERNAL` when a row cannot be rewritten (nothing was changed).
   */
  rebaseAll(rebase: GalleryRebase): GalleryRewritten;
}

/** Key-value facts about the studio database (`studio_meta`, infra: SQLite). */
export interface StudioMeta {
  read(key: string): string | undefined;
  write(key: string, value: string): void;
  /** Deletes the row of `key`; a key with no row is left as it is. */
  remove(key: string): void;
}

/** The sidecar files a data-dir repair reads and rewrites; the frames module's `FrameFiles` is one. */
export interface SidecarFiles {
  /** A text file's content; `undefined` when it is not there or cannot be read. */
  readText(path: string): Promise<string | undefined>;
  /** Replaces a text file through a temp name, so a reader never sees half of it. */
  writeText(path: string, text: string): Promise<void>;
}

/** The job queue as a gallery move needs it. */
export interface GalleryQueue {
  /** Why a move must not start now (a job runs or waits), as a human line; undefined when it may. */
  busy(): string | undefined;
  /**
   * Holds the queue so no job starts during the move. The returned function releases it, and
   * resumes the queue only when this call is what paused it.
   */
  pause(): () => void;
}
