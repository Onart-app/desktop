import type { Placed } from '../../system/index.ts';
import type { ImageSize, Margins } from '../domain/crop-plan.ts';
import type { QueryTerm } from '../domain/frame-query.ts';
import type { SheetGrid } from '../domain/sheet-grid.ts';
import type {
  Asset,
  AssetFormat,
  Author,
  AuthorKind,
  CardId,
  Collection,
  CollectionId,
  Frame,
  FrameId,
  Ground,
  AssetId,
  FrameStatus,
  PickAction,
  ProjectId,
  ThreadId,
  TurnId,
  VoteFilter,
  WorkspaceId,
} from '@onart/contracts';

/** Filters of `frames.list`; the newest frame comes first. */
export interface FrameFilter {
  readonly projectId?: ProjectId | undefined;
  readonly threadId?: ThreadId | undefined;
  readonly turnId?: TurnId | undefined;
  /** Only the frames of this workspace's projects. */
  readonly workspaceId?: WorkspaceId | undefined;
  /** Only the frames of normal workspaces' projects: what an agent may see (the anonymous session is the user's alone). */
  readonly normalOnly?: boolean | undefined;
  readonly status?: FrameStatus | undefined;
  /** Only the frames of a set of the buckets «no vote · liked · disliked» (`VoteFilter`); every frame when absent. */
  readonly vote?: VoteFilter | undefined;
  /** Only the frames in «Обране» (`true`) or only those not in it (`false`); both when absent. */
  readonly favorite?: boolean | undefined;
  /** Only the frames in this collection, newest first like «Обране»; every frame when absent. */
  readonly collection?: CollectionId | undefined;
  /** Only the user's frames or only the agents' (by the frame's author); both when absent. */
  readonly author?: AuthorKind | undefined;
  /** Only the frames every term of which matches (`queryTerms`: the prompt, the model, the file or import name, the seed); every frame when absent or empty. */
  readonly query?: readonly QueryTerm[] | undefined;
  /**
   * `main` folds every card to one row: the main version, and in the trash also a version that was deleted alone
   * (one without `trashedFrom.card`) or has no main in the trash to fold under, so no trashed row lies there without a tile. `all`
   * (the default) lists every row, versions included: the project delete, the sheets, the checks that must see every row depend on it.
   */
  readonly versions?: 'main' | 'all' | undefined;
  /** Page size; the repository's default when absent. */
  readonly limit?: number | undefined;
  /** The `nextCursor` of the previous page. */
  readonly cursor?: string | undefined;
}

/** One page of frames; `nextCursor` is null on the last page. */
export interface FramePage {
  readonly items: Frame[];
  readonly nextCursor: string | null;
}

/**
 * Where frames are indexed (infra: SQLite; the sidecars are the source of truth).
 * Synchronous like the other repositories: one writer.
 */
export interface FrameRepository {
  /**
   * Stores a new frame in the first place of its project's own order: the position is taken inside the
   * statement, one above the project's highest, so two saves never share one.

   * The frame joins the card `cardIdOf(frame)` names (its own, when it names none). `asMain` (default `true`) makes it the
   * card's main: the marks and the place of the main it replaces (position, vote, favourite, comment) pass to it and leave that
   * row, which becomes a version, in the same transaction; the frame's own marks are then dropped. With `asMain: false` the frame
   * is stored as a version of the card, holding no mark and no place; its card must already have a main. `cardId`, `main` and
   * `versionCount` of the frame are never stored as given: `update` and `relocate` leave them alone too.
   * @throws {AppError} `CONFLICT` when the id or the file name is taken; `INVALID_INPUT` for `asMain: false` into a card that
   * has no row.
   */
  insert(frame: Frame, options?: { readonly asMain?: boolean }): void;
  /**
   * Passes the card's main to its version `id`: the main's marks and place move to `id` and leave the old main,
   * which becomes a version, in one transaction; no journal row is written. Whatever the versions' status: the caller checks
   * that `id` is the one to show. Returns the id of the main it replaced, which is `id` itself (nothing changes) when `id` is the
   * main already.
   * @throws {AppError} `NOT_FOUND` when no frame has this id.
   */
  setMain(id: FrameId): FrameId;
  /**
   * Takes the row `id` out of its card into a card of its own, `cardId`: it becomes that card's main, with the
   * marks it holds (a version holds none) and, when it was a version, the first place of its project. Whatever its status. The
   * caller passes the main on first when `id` is the main of a card that has other rows (`setMain`): the card it leaves must
   * keep one.
   * @throws {AppError} `NOT_FOUND` when no frame has this id.
   */
  leaveCard(id: FrameId, cardId: CardId): void;
  /**
   * Every row of the card, oldest first (by row order): active, trashed and purged ones too, since the stubs of a history
   * are what a deleted version leaves. Each as a read of the row is, `main`, `cardId` and `versionCount` included. Empty for a
   * card that has no row.
   */
  versionsOf(cardId: CardId): Frame[];
  findById(id: FrameId): Frame | undefined;
  /** An active frame of the project with this key; trashed frames do not count. */
  findActiveByKey(projectId: ProjectId, key: string): Frame | undefined;
  /**
   * A frame of the project already uses this file name, in whatever folder it was saved (a trashed one keeps
   * its name): a name is unique per project, so a new frame never repeats an old thread folder's name.
   */
  baseNameTaken(projectId: ProjectId, baseName: string): boolean;
  /**
   * Which of the models `ids` a frame was ever made with, whatever its status (a frame in the trash or purged still says the model drew
   * once on this PC); the anonymous session's frames never count. Reads the frames, keeps nothing.
   */
  modelsDrawn(ids: readonly string[]): ReadonlySet<string>;
  /**
   * Replaces what changes after a frame is saved: its status, vote, favourite mark, comment and file paths. The rest of
   * the frame (and its file name) never changes, its card and its being the main included (`insert`, `setMain` write those).
   * A main that comes back from the trash (`trashed` to `active`) takes the first place of its project's own order, in the
   * same statement; any other change keeps its place.
   * @throws {AppError} `NOT_FOUND` when no frame has this id.
   */
  update(frame: Frame): void;
  /**
   * Re-indexes a frame under another project, thread, turn and file name (`frames.move`, `frames.restore` into another
   * project): writes the placement columns beside everything `update` writes. The one place a frame
   * changes project; its id, key and creation time stay, and a main takes the first place of the new project's own order
   * (in the same statement; a version holds no place). With `card` the row also takes that card in the same
   * transaction (`leaveCard`'s change for `main: true`; `main: false` makes it a version of the card, holding no mark and no
   * place): a write that fails changes neither the card nor the row. It also clears a recorded move (`markMove`), as `update` does.
   * @throws {AppError} `NOT_FOUND` when no frame has this id, `CONFLICT` when the new place already holds a frame
   * of that file name.
   */
  relocate(frame: Frame, card?: CardPlace): void;
  /**
   * Drops a frame's row from this store, with the pick-journal entries that name it and its jobs' links to it, never its
   * files: the frame lives on in another store (a frame moved out of the anonymous session's database into a project's).
   * A frame that is not here is left as it is.
   */
  drop(id: FrameId): void;
  /**
   * Pages frames. A list of one project (not its trash, not the «Обране» view) comes in the project's own order, highest
   * position first, and its cursor is of that kind; the trash comes by when its frames entered it, the last first (`trashedAt`,
   * then the row id), with the same kind of cursor; every other list is newest first by row id, with a cursor of its own kind.
   * @throws {AppError} `INVALID_INPUT` for a cursor it did not issue, or one of the other kind.
   */
  list(filter: FrameFilter): FramePage;
  /** The active mains of a project in its own order, highest position first (the order `list` pages in): one row per card. */
  listOrder(projectId: ProjectId): Placed<FrameId>[];
  /** Writes positions (`frames.order`). Synchronous with the `listOrder` read before it: nothing interleaves. */
  setPositions(places: readonly Placed<FrameId>[]): void;
  /**
   * `ids` that exist, lowest position first (then oldest row first): the order a block that moves or comes back is
   * written in, so it keeps its relative order in its new first place.
   */
  inPositionOrder(ids: readonly FrameId[]): FrameId[];
  /**
   * `ids` that exist, newest row first: the time order every list but a project's own has (`frames.arrange`).
   * A version stands for nothing here; the caller names the cards' mains.
   */
  inTimeOrder(ids: readonly FrameId[]): FrameId[];
  /**
   * Every frame of the project (or one thread) that is liked, disliked or has a comment, trashed ones
   * too, oldest first: what `picks.list` calls `current`.
   */
  listPicked(filter: { projectId: ProjectId; threadId?: ThreadId | undefined }): Frame[];
  /**
   * Records on the frame's row where its files are being moved (`moving`), or clears it (`undefined`): the journal of a file
   * move, so a crash between the steps is resolved on the next start. A mark without `from` is the start move out of
   * `<root>\_trash`, rolled forward; a mark with `from` is a `movePair` move, rolled back. `update` and
   * `relocate` clear it too (they write the frame as it is): the statement that commits the row ends the journal.
   * @throws {AppError} `NOT_FOUND` when no frame has this id.
   */
  markMove(id: FrameId, move: FrameMove | undefined): void;
  /** The move the frame's row records, if any: the one-row read of {@link FrameRepository.listMoves}. */
  pendingMove(id: FrameId): FrameMove | undefined;
  /** Every frame whose row records an unfinished move, with where it was going (and, for a `movePair` move, where it came from). */
  listMoves(): { frame: Frame; to: TrashMoveTarget; from?: TrashMoveTarget }[];
  /**
   * The paths (lower case) the trashed frames' rows name: their image and sidecar, and the target of a move they record
   * (`moving`). A name in a trash folder stays taken while its row waits, also after the user
   * deleted the file, and while a recorded move waits for its file. Only a trashed row can lie in a trash
   * folder, so only those are read; read once per call that picks names.
   */
  trashedNames(): Set<string>;
}

/**
 * Where the user's collections are kept (infra: SQLite). A collection belongs to one workspace; its members are
 * the frames that hold a card's marks (mains), like «Обране», and they follow the card when its main passes to another version.
 * Membership ends with the frame's purge, the collection's delete, the project's removal and the workspace's removal: the
 * repository of frames does the first and the third, `remove` the rest. Synchronous like the other repositories.
 */
export interface CollectionRepository {
  /** The collections of a workspace (every workspace when absent), in the order they were made, each with its count of active frames. */
  list(workspaceId?: WorkspaceId): Collection[];
  findById(id: CollectionId): Collection | undefined;
  /** Stores a new collection (its `count` is 0). @throws {AppError} `CONFLICT` for a name the workspace has exactly as written. */
  insert(collection: Omit<Collection, 'count'>): void;
  /** @throws {AppError} `NOT_FOUND` for an unknown id; `CONFLICT` for a name the workspace has exactly as written. */
  rename(id: CollectionId, name: string): void;
  /** Removes the collection with its list of frames (never a frame). @throws {AppError} `NOT_FOUND` for an unknown id. */
  remove(id: CollectionId): void;
  /** Puts frames in; those already in stay. Returns the ids that were not in. */
  put(id: CollectionId, frameIds: readonly FrameId[]): FrameId[];
  /** Takes frames out. Returns the ids that were in. */
  take(id: CollectionId, frameIds: readonly FrameId[]): FrameId[];
}

/** Where a frame's image and sidecar go in a move (Windows absolute paths). */
export interface TrashMoveTarget {
  readonly image: string;
  readonly sidecar: string;
}

/** A move a frame's row records (`FrameRepository.markMove`): where its files are going, and with `from` where they come from. */
export interface FrameMove {
  readonly to: TrashMoveTarget;
  /** Set by `movePair`: the files go back here at the next start unless the row followed them. Absent: the start move, rolled forward. */
  readonly from?: TrashMoveTarget | undefined;
}

/** A move an asset's row records (`AssetRepository.markMove`): the file goes from the place the row names to `to`. */
export interface AssetMove {
  readonly from: string;
  readonly to: string;
}

/** The card a `relocate` puts a row in: `main: true` makes it that card's main (a card of its own), `false` a version of it. */
export interface CardPlace {
  readonly id: CardId;
  readonly main: boolean;
}

/** What the start move into the shared trash reads of the disk beyond `FrameFiles` (infra: node:fs). */
export interface TrashDisk {
  /** The sha256 of a file as lowercase hex; `undefined` when it is not there. */
  sha256(path: string): Promise<string | undefined>;
  /**
   * True when the folders holding `a` and `b` (the nearest existing ones, links followed) lie on one volume: a rename
   * moves between them. False when one cannot be read: the verified copy then.
   */
  sameVolume(a: string, b: string): Promise<boolean>;
  /** Every file and folder below `folder` (links not followed), Windows absolute paths; both empty when it is missing. */
  list(folder: string): Promise<{ files: string[]; folders: string[] }>;
}

/**
 * One line of the pick journal: who liked, disliked, cleared the vote of, trashed or restored a frame, or set its
 * comment, and when.
 */
export interface PickJournalEntry {
  /** Monotonic, from 1; what `onart picks --since` resumes from. */
  readonly seq: number;
  readonly frameId: FrameId;
  readonly threadId: ThreadId;
  readonly action: PickAction;
  readonly author: Author;
  /** ISO time, UTC. */
  readonly at: string;
  /** On a `comment` entry only: the new text, `null` when the comment was deleted. */
  readonly comment?: string | null;
}

/** What a journal read is limited to: a project or one of its threads. */
export interface PickJournalScope {
  readonly projectId?: ProjectId | undefined;
  readonly threadId?: ThreadId | undefined;
}

/** The append-only journal of picks (infra: SQLite). Entries are never changed or removed. */
export interface PickJournal {
  /** Adds an entry at the end and returns it with its `seq`. */
  append(draft: Omit<PickJournalEntry, 'seq'>): PickJournalEntry;
  /** Entries after `sinceSeq` (all when absent), oldest first, at most `limit`, of the scope (every thread when it names none). */
  list(
    filter?: PickJournalScope & {
      sinceSeq?: number | undefined;
      limit?: number | undefined;
    },
  ): PickJournalEntry[];
  /** The newest `seq` of the scope; 0 when it has no entry. */
  newestSeq(scope?: PickJournalScope): number;
}

/** Where imported images are indexed (infra: SQLite). */
export interface AssetRepository {
  /** @throws {AppError} `CONFLICT` when the project already has an asset with this hash. */
  insert(asset: Asset): void;
  findById(id: AssetId): Asset | undefined;
  findByHash(projectId: ProjectId, sha256: string): Asset | undefined;
  /** Every asset of the project, oldest first (a project's deletion removes their files). */
  listByProject(projectId: ProjectId): Asset[];
  /**
   * Every asset, of any project, whose file is `path` (Windows path; letters compared without case): two projects
   * that share an output root can name one reference file, and a deletion must not take it from the other.
   */
  findByPath(path: string): Asset[];
  /**
   * Gives an asset to another project and a new file (a workspace delete that gathers every frame in one project takes the
   * references along); its id stays, so a request that names it still resolves. The same statement ends the record of the
   * move (`markMove`), or with `pending` writes that record instead: an adopted file's source that is still to go.
   * @throws {AppError} `CONFLICT` when the target project already has an asset with this hash, `NOT_FOUND` for an unknown asset.
   */
  reparent(id: AssetId, projectId: ProjectId, path: string, pending?: AssetMove): void;
  /**
   * Records the move of an asset's file before it moves (`move`), or clears the record (`undefined`): a crash in between leaves
   * the record, and the next start's reconcile puts the file back. `reparent` clears it in the statement that writes the new
   * place, as a frame's row write ends its own (`FrameRepository.markMove`).
   * @throws {AppError} `NOT_FOUND` for an unknown asset.
   */
  markMove(id: AssetId, move: AssetMove | undefined): void;
  /** The move the asset's row records, if any. */
  pendingMove(id: AssetId): AssetMove | undefined;
  /** Every asset whose row records a move, oldest first: what the start-up reconcile puts right. */
  listMoves(): { asset: Asset; move: AssetMove }[];
  /**
   * Drops an asset's row, never its file (the caller removes the file when no other asset names it): the undo of an import
   * that a failed keep from the anonymous session made. An unknown id changes nothing.
   */
  remove(id: AssetId): void;
}

/**
 * What reading an image tells: its content hash, format, pixel size (with the EXIF orientation applied: what
 * a viewer draws), whether it has an alpha channel and its ground (what its edge is, the picture flattened on white).
 */
export interface ImageInfo {
  readonly sha256: string;
  readonly format: AssetFormat;
  readonly width: number;
  readonly height: number;
  readonly hasAlpha: boolean;
  readonly ground: Ground;
}

/** A rectangle of a picture, in px from its top left corner: where an engine's drawn box is cut to the frame's exact size. */
export interface CropBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The file side of frames and assets (infra: node:fs). Paths are Windows absolute paths.
 * Nothing here overwrites a file, and the only deletions are `remove` and `removeEmptyFolder`, which only the
 * user's own «delete for good» (`purgeFrames`, `purgeProject`) calls, with paths proven below the project's root.
 */
export interface FrameFiles {
  /**
   * Reads a PNG, JPEG or WebP: hash, oriented pixel size and alpha.
   * @throws {AppError} `NOT_FOUND` when the file is missing, `INVALID_INPUT` when it is not
   * a readable PNG, JPEG or WebP.
   */
  inspect(path: string): Promise<ImageInfo>;
  /**
   * The same for bytes that arrived over the API: the format is sniffed from the magic bytes
   * and confirmed by a decoder, then the whole picture is decoded once, so no frame ever exists whose preview
   * cannot be made.
   * @throws {AppError} `INVALID_INPUT` with `details` `ImportRefused`: `format` (not PNG, JPEG or WebP, or
   * animated), `too-large` (over the pixel limit) or `unreadable` (a broken file).
   */
  inspectBytes(bytes: Uint8Array): Promise<ImageInfo>;
  /**
   * What an import stores for uploaded bytes: PNG, JPEG and WebP as they are; a TIFF, an AVIF or a still GIF as a
   * lossless PNG (orientation applied). It runs before `inspectBytes`, which still judges what comes out.
   * @throws {AppError} `INVALID_INPUT` with `details` `ImportRefused`: `format` (not one of those, or animated or
   * multi-page), `too-large` (over the pixel limit) or `unreadable` (a broken file).
   */
  normalizeBytes(bytes: Uint8Array): Promise<Uint8Array>;
  /**
   * The same for a file on disk (`assets.import` by path): the bytes of the PNG made of a TIFF, an AVIF or a still GIF, or
   * `undefined` for any other file, which `inspect` then judges as it always did.
   * @throws {AppError} `NOT_FOUND` when the file is missing; `INVALID_INPUT` with `details` `ImportRefused` as `normalizeBytes`.
   */
  normalizeFile(path: string): Promise<Uint8Array | undefined>;
  /**
   * Writes bytes to a new file under a temp name, then renames it into place, creating folders.
   * @throws {AppError} `CONFLICT` when `path` exists.
   */
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  /**
   * Whether `path` is there. Answers `false` only when the path is not there (a missing file, folder, drive or share, or a file
   * where a folder was expected); any other failure (access denied, a disk error, a drive that did not answer) is thrown, never
   * read as `false`, so a caller never treats a file it could not look up as gone.
   * @throws {AppError} `INTERNAL` when the lookup failed for any reason but «not there».
   */
  exists(path: string): Promise<boolean>;
  /**
   * Moves a file into place, creating its folders: an engine's output into the project, a frame
   * into or out of `_trash/`. Never replaces:
   * @throws {AppError} `CONFLICT` when `target` exists.
   */
  moveIn(source: string, target: string): Promise<void>;
  /**
   * Cuts `box` out of the picture at `source` into a PNG at `target` (alpha kept), creating folders, and removes `source` as
   * `moveIn` does: an engine's drawn box becomes the frame's exact size. Never replaces:
   * @throws {AppError} `CONFLICT` when `target` exists; `NOT_FOUND` when `source` is missing; `INVALID_INPUT` when the picture
   * is unreadable or `box` is not inside it.
   */
  cropIn(source: string, target: string, box: CropBox): Promise<void>;
  /**
   * The same cut for a picture in memory (a session picture, which never touches a plain file): the PNG bytes of `box`.
   * @throws {AppError} `INVALID_INPUT` when the picture is unreadable or `box` is not inside it.
   */
  cropBytes(bytes: Uint8Array, box: CropBox): Promise<Uint8Array>;
  /**
   * The PNG bytes of a picture scaled to `size` (a smooth resample, its EXIF orientation applied, alpha kept): the pixels of a
   * scale `frames.crop` lays its rectangle on.
   * @throws {AppError} `INVALID_INPUT` when the picture is unreadable.
   */
  resampleBytes(bytes: Uint8Array, size: ImageSize): Promise<Uint8Array>;
  /**
   * The PNG bytes of a canvas: the `visible` box of the picture with `margins` added around it, each margin the copy of the picture's
   * own edge pixels and opaque (the picture's alpha stays where the picture is). The size is the box's plus the margins'.
   * @throws {AppError} `INVALID_INPUT` when the picture is unreadable or `visible` is not inside it.
   */
  growBytes(bytes: Uint8Array, canvas: { visible: CropBox; margins: Margins }): Promise<Uint8Array>;
  /**
   * The PNG bytes of an area mask of `size`: white (the edit kind's plain mask) everywhere outside `keep`, black inside it. A `keep`
   * with no width or height masks the whole picture.
   */
  maskBytes(size: ImageSize, keep: CropBox): Promise<Uint8Array>;
  /**
   * Copies a file, creating folders; a `target` that already exists is left as it is. With `failIfExists` the copy claims the
   * name or fails: a `target` that is there, even one that appeared while the copy ran, is never taken for the caller's own.
   * @throws {AppError} `CONFLICT` when `failIfExists` is set and `target` exists.
   */
  copyIn(
    source: string,
    target: string,
    options?: { readonly failIfExists?: boolean },
  ): Promise<void>;
  /**
   * Deletes one file for good; a file that is not there is fine (a retry after a partial purge).
   * Never a folder. The caller proves the path is one it may delete (`assertBelow`, a preview of the cache).
   * @throws {AppError} `INTERNAL` when the file cannot be deleted (it is in use, the disk refuses) or `path` is a folder.
   */
  remove(path: string): Promise<void>;
  /**
   * Removes one folder when it is empty (never recursive, never a link); true when it went. A missing, non-empty or
   * linked folder is left and answers false, and so is one that a link between `root` and it (a junction the user put inside the
   * root) sends outside `root`'s own real place. The caller proves `path` is `root` or lies below it.
   * @throws {AppError} `INTERNAL` when the disk refuses for another reason.
   */
  removeEmptyFolder(path: string, root: string): Promise<boolean>;
  /**
   * Removes the files directly in `folder` that carry the studio's own temp name (`<name>.<8 hex>.part`, what a copy or a write
   * a crash cut short left beside its target) and answers how many went; a folder that is not there has none. Nothing else is
   * touched, a file that will not go stays.
   * @throws {AppError} `INTERNAL` when the folder cannot be read.
   */
  removeTemps(folder: string): Promise<number>;
  /** Writes a text file (a sidecar) under a temp name first, then renames it into place. */
  writeText(path: string, text: string): Promise<void>;
  /** Reads a text file (a sidecar); `undefined` when it is not there or cannot be read. */
  readText(path: string): Promise<string | undefined>;
}

/** What encoding one preview needs. */
export interface ResizeRequest {
  /** The original image (a frame's PNG), a Windows absolute path. */
  readonly source: string;
  /** Where the WebP goes, a Windows absolute path; its folder may not exist yet. */
  readonly target: string;
  /** The preview's long side in pixels; a smaller original keeps its own size. */
  readonly longSide: number;
}

/**
 * Makes preview images (infra: sharp). Never touches `source`, and never leaves a half
 * file at `target`: it writes a temp name and renames it into place.
 */
export interface ImageResizer {
  /**
   * Encodes `source` as a lossy WebP whose long side is `longSide` px (never upscaled, metadata
   * stripped), creating `target`'s folders.
   * @throws {AppError} `NOT_FOUND` when `source` is missing, `INTERNAL` when it cannot be decoded.
   */
  toWebp(request: ResizeRequest): Promise<void>;
}

/** Reads a frame's file and re-encodes it for saving (infra: node:fs and sharp). */
export interface ImageTranscoder {
  /** The file's bytes. @throws {AppError} `NOT_FOUND` (details.path) when it is gone. */
  read(source: string): Promise<Uint8Array>;
  /**
   * The picture as JPEG (quality 92, alpha flattened onto white), WebP (quality 90, alpha kept) or PNG (alpha
   * kept; an imported JPEG or WebP made PNG for the clipboard); EXIF orientation is applied, other metadata
   * is not carried over. `source` is a file's path or the picture's bytes (a session picture, opened in memory and
   * never written plain); with `longSide` the picture is first fitted inside that many pixels on its long side (never
   * enlarged) and encoded as a preview is (WebP quality 80): the preview of a session frame, which no plain file may hold.
   * @throws {AppError} `NOT_FOUND` (details.path) when a `source` path is gone, `INTERNAL` on an encode failure.
   */
  transcode(input: {
    source: string | Uint8Array;
    format: 'png' | 'jpeg' | 'webp';
    longSide?: number;
  }): Promise<Uint8Array>;
}

/**
 * The one reader of a stored picture's bytes: a normal frame's or asset's bytes are its file (`ImageTranscoder.read`),
 * a frame's or asset's of the anonymous session are opened from its sealed container in memory, per call, and kept nowhere.
 * Every reader of a stored picture — export, preview, a post-process source, an engine input — goes through it, so none
 * can see ciphertext or plaintext of the wrong kind.
 */
export interface FrameBytes {
  /**
   * The picture of a frame or asset as it was made.
   * @throws {AppError} `NOT_FOUND` (details.path) when the file is gone; `CONFLICT` (`details.reason: 'anonymous'`) for a
   * session picture once the session ended (no key); `INTERNAL` for a damaged container.
   */
  read(source: Frame | Asset): Promise<Uint8Array>;
}

/** Shows a file in the desktop's file manager, selected (infra: Explorer; tests: a recorder). */
export interface FileRevealer {
  /** @throws {AppError} `NOT_FOUND` when the file does not exist. */
  reveal(path: string): Promise<void>;
}

/** What composing one contact sheet needs. */
export interface SheetRequest {
  /** The frames' PNGs in sheet order (row by row), Windows absolute paths. */
  readonly sources: readonly string[];
  readonly grid: SheetGrid;
}

/** A composed contact sheet: the PNG's bytes in base64 and its size in pixels. Nothing of it is written anywhere. */
export interface ComposedSheet {
  readonly png: string;
  readonly width: number;
  readonly height: number;
}

/** Composes contact sheets of turns (infra: sharp). Never touches a source and writes nothing: the PNG is the answer. */
export interface ContactSheets {
  /**
   * Draws every source scaled to fit its cell (centred, never cropped) on a dark canvas and returns the PNG.
   * @throws {AppError} `NOT_FOUND` when a source is missing, `INTERNAL` when one cannot be decoded.
   */
  compose(request: SheetRequest): Promise<ComposedSheet>;
}
