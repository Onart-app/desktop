// The frames module's fakes: in-memory frames, the pick journal, assets and frame files, and fake image bytes.

export { fakeImageBytes } from './fake-image.ts';
export type { FakeImageOptions } from './fake-image.ts';
export { makeMemoryTranscoder } from './memory-transcoder.ts';
export { makeMemoryCollections } from './memory-collections.ts';

import { createHash } from 'node:crypto';

import {
  AppError,
  cardIdOf,
  isGeneratedFrame,
  isMainFrame,
  passesFavorite,
  passesVote,
} from '@onart/contracts';

import { makeMemorySessionFolders } from '../../projects/testing/index.ts';
import { dropTemps } from './drop-temps.ts';
import { withVolumes } from './volumes.ts';
import {
  cropFakeImage,
  growFakeImage,
  maskFakeImage,
  normalizeFakeFile,
  normalizeFakeImage,
  pictureFacts,
  readFakeImage,
  resampleFakeImage,
} from './fake-image.ts';
import { makeCardRows, makePlaces, storedAs, trashMovesOver, withCount } from './frame-rows.ts';
import { baseNameOf, dropOver, locateIn, namesTaken, relocateOver } from './row-writes.ts';

import type { MemberSets } from './frame-rows.ts';
import type { Unpluggable } from './volumes.ts';

import type {
  CropBox,
  FrameFiles,
  FrameFilter,
  FrameMove,
  FramePage,
  FrameRepository,
  ImageInfo,
  PickJournal,
  PickJournalEntry,
  PickJournalScope,
  TrashDisk,
} from '../application/ports.ts';

import type { TrashPlaces } from '../domain/trash-path.ts';
import type { Frame, FrameId, ProjectId, ThreadId } from '@onart/contracts';

/** An in-memory `FrameRepository`; `rows` is what it keeps, in insert order. */
interface MemoryFrames extends FrameRepository {
  readonly rows: Frame[];
  /** The places in each project's own order, by frame (what the SQLite table keeps in `position`). */
  readonly places: Map<FrameId, number>;
  /** The unfinished file moves by frame id (`markMove`); `update` and `relocate` clear one. */
  readonly moves: Map<FrameId, FrameMove>;
  /** The frames in each collection (what `collection_frames` keeps): a purge empties a frame's, a card's main passes its on. */
  readonly members: MemberSets;
}

const sameSide = (frame: Frame, filter: FrameFilter): boolean =>
  filter.author === undefined || (frame.author === 'user') === (filter.author === 'user');

const inPlace = (frame: Frame, filter: FrameFilter): boolean =>
  (filter.projectId === undefined || frame.projectId === filter.projectId) &&
  (filter.threadId === undefined || frame.threadId === filter.threadId) &&
  (filter.turnId === undefined || frame.turnId === filter.turnId);

/** `versions: 'main'` keeps a card's main and, in the trash, a version with no main in the trash to fold under (the repository's fold). */
const unfolded = (rows: readonly Frame[], frame: Frame, filter: FrameFilter): boolean =>
  filter.versions !== 'main' ||
  isMainFrame(frame) ||
  (frame.status === 'trashed' &&
    (frame.trashedFrom?.card !== true ||
      !rows.some(
        (row) => cardIdOf(row) === cardIdOf(frame) && isMainFrame(row) && row.status === 'trashed',
      )));

const matches = (
  rows: readonly Frame[],
  members: MemberSets,
  frame: Frame,
  filter: FrameFilter,
): boolean =>
  inPlace(frame, filter) &&
  (filter.collection === undefined || members.get(filter.collection)?.has(frame.id) === true) &&
  (filter.status === undefined || frame.status === filter.status) &&
  passesVote(frame.vote, filter.vote) &&
  passesFavorite(frame.favorite, filter.favorite) &&
  unfolded(rows, frame, filter) &&
  sameSide(frame, filter);

/** Voted or commented now; a purged frame is neither (its files and its pick are gone). */
const isPicked = (frame: Frame): boolean => frame.status !== 'purged' && hasPick(frame);

const hasPick = (frame: Frame): boolean =>
  frame.vote !== undefined || (frame.comment ?? null) !== null;

/**
 * The fake's `list`: newest first, in the project's own order for one project's live frames, by when they entered it for the trash;
 * the cursor is how many were skipped.
 */
const listOver = (
  rows: readonly Frame[],
  members: MemberSets,
  inOwnOrder: (projectId: ProjectId) => Frame[],
  filter: FrameFilter,
): FramePage => {
  const trash = filter.status === 'trashed';
  const own =
    filter.projectId !== undefined &&
    !trash &&
    filter.favorite !== true &&
    filter.collection === undefined;
  const found = own ? inOwnOrder(filter.projectId) : rows.toReversed();
  const ordered = trash ? found.toSorted((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0)) : found;
  const newest = ordered.filter((row) => matches(rows, members, row, filter));
  const skip = filter.cursor === undefined ? 0 : Number(filter.cursor);
  const limit = filter.limit ?? 50;
  const items = newest.slice(skip, skip + limit).map((row) => withCount(rows, row));
  return { items, nextCursor: skip + limit < newest.length ? String(skip + limit) : null };
};

/** Builds an empty `MemoryFrames`: newest first on `list`, cursor = how many were skipped. */
export const makeMemoryFrames = (): MemoryFrames => {
  const rows: Frame[] = [];
  const { places, firstPlace, inOwnOrder, ordering } = makePlaces(rows);
  const moves = new Map<FrameId, FrameMove>();
  const members: MemberSets = new Map();
  const { placeInCard, ...cards } = makeCardRows(rows, places, firstPlace, members);
  const read = (row: Frame | undefined): Frame | undefined =>
    row === undefined ? undefined : withCount(rows, row);
  return {
    rows,
    places,
    moves,
    members,
    ...trashMovesOver(rows, moves),
    ...cards,
    insert: (frame, options) => {
      const clash = rows.some((row) => row.id === frame.id) || namesTaken(rows, frame);
      if (clash) {
        throw new AppError(
          'CONFLICT',
          `Frame ${frame.id} or its name ${baseNameOf(frame)} is taken`,
        );
      }
      cards.insert(frame, options);
    },
    findById: (id) => read(rows.find((row) => row.id === id)),
    findActiveByKey: (projectId, key) =>
      read(
        rows.find(
          (row) => row.projectId === projectId && row.key === key && row.status === 'active',
        ),
      ),
    baseNameTaken: (projectId, name) =>
      rows.some((row) => row.projectId === projectId && baseNameOf(row) === name),
    modelsDrawn: (ids) =>
      new Set(
        rows.flatMap((row) =>
          isGeneratedFrame(row) && ids.includes(row.model) ? [row.model] : [],
        ),
      ),
    update: (frame) => {
      const { index, held } = locateIn(rows, frame);
      moves.delete(frame.id);
      rows[index] = storedAs(frame, held);
      if (frame.status === 'purged') {
        for (const set of members.values()) {
          set.delete(frame.id);
        }
      }
    },
    relocate: relocateOver(rows, { places, firstPlace, moves, placeInCard }),
    drop: dropOver(rows, places, moves),
    list: (filter) => listOver(rows, members, inOwnOrder, filter),
    ...ordering,
    listPicked: ({ projectId, threadId }) =>
      rows
        .filter(
          (row) =>
            row.projectId === projectId &&
            (threadId === undefined || row.threadId === threadId) &&
            isPicked(row),
        )
        .map((row) => withCount(rows, row)),
  };
};

/** An in-memory `PickJournal`; `entries` is what it keeps. */
interface MemoryPickJournal extends PickJournal {
  readonly entries: PickJournalEntry[];
}

/**
 * Builds an empty `MemoryPickJournal`: `seq` counts from 1. A read by project needs to know
 * which project a thread belongs to: `projectOf` says (a test that reads by project passes it).
 */
export const makeMemoryPickJournal = (
  projectOf: (threadId: ThreadId) => ProjectId | undefined = () => undefined,
): MemoryPickJournal => {
  const entries: PickJournalEntry[] = [];
  const inScope = (entry: PickJournalEntry, scope: PickJournalScope): boolean =>
    (scope.threadId === undefined || entry.threadId === scope.threadId) &&
    (scope.projectId === undefined || projectOf(entry.threadId) === scope.projectId);
  return {
    entries,
    append: (draft) => {
      const entry = { ...draft, seq: entries.length + 1 };
      entries.push(entry);
      return entry;
    },
    list: (filter = {}) =>
      entries
        .filter((entry) => entry.seq > (filter.sinceSeq ?? 0) && inScope(entry, filter))
        .slice(0, filter.limit),
    newestSeq: (scope = {}) => entries.filter((entry) => inScope(entry, scope)).at(-1)?.seq ?? 0,
  };
};

/** What a test hands `addImage`: an `ImageInfo` that may leave `hasAlpha` (it then has none) and `ground` (white) out. */
type ImageFacts = Omit<ImageInfo, 'hasAlpha' | 'ground'> & {
  readonly hasAlpha?: boolean;
  readonly ground?: ImageInfo['ground'];
};

/** A file of the in-memory disk: the image facts it reads as, or text, or the bytes written. */
interface MemoryFile {
  readonly info?: ImageFacts;
  readonly text?: string;
  readonly bytes?: Uint8Array;
}

/** An in-memory `FrameFiles`: `disk` maps a path to what lies there. */
interface MemoryFrameFiles extends FrameFiles, Unpluggable {
  readonly disk: Map<string, MemoryFile>;
  /** Puts an image at `path` as if the engine or the user had written it. */
  addImage(path: string, info: ImageFacts): void;
  /** The folders `removeEmptyFolder` was asked about and removed, in order. */
  readonly removedFolders: string[];
  /** Folders that exist although no file lies in them (made by `makeFolder`). */
  makeFolder(path: string): void;
}

/** Whether a file or a folder is at `path`: a folder exists when it was made or holds a file, as on a disk. */
const existsOn = (
  disk: ReadonlyMap<string, MemoryFile>,
  folders: ReadonlySet<string>,
  path: string,
): boolean => {
  if (disk.has(path) || folders.has(path)) {
    return true;
  }
  const inside = `${path}\\`;
  // the keys are walked in place: a copy of every key per call made a big gallery's delete quadratic
  for (const key of disk.keys()) {
    if (key.startsWith(inside)) {
      return true;
    }
  }
  return false;
};

/** Refuses a `target` that is on the disk already (`moveIn`, and `copyIn` with `failIfExists`). */
const refuseTaken = (disk: ReadonlyMap<string, MemoryFile>, target: string): void => {
  if (disk.has(target)) {
    throw new AppError('CONFLICT', `${target} exists`);
  }
};

/** The file `cropIn` leaves: the box's size, the source's alpha, a hash of its own; bytes are cut as `cropBytes` cuts them. */
const croppedFile = (file: MemoryFile, box: CropBox): MemoryFile => {
  if (file.bytes !== undefined) {
    const bytes = cropFakeImage(file.bytes, box);
    const info = pictureFacts(bytes);
    return info === undefined ? { bytes } : { info, bytes };
  }
  if (
    file.info === undefined ||
    box.left + box.width > file.info.width ||
    box.top + box.height > file.info.height
  ) {
    throw new AppError('INVALID_INPUT', 'The file is not a picture the box is inside');
  }
  const sha256 = createHash('sha256')
    .update(
      `${file.info.sha256}:${String(box.left)},${String(box.top)},${String(box.width)}x${String(box.height)}`,
    )
    .digest('hex');
  return { info: { ...file.info, sha256, width: box.width, height: box.height } };
};

/** The file at `path`, or `NOT_FOUND`. */
const needIn = (disk: ReadonlyMap<string, MemoryFile>, path: string): MemoryFile => {
  const file = disk.get(path);
  if (file === undefined) {
    throw new AppError('NOT_FOUND', `No file ${path}`, { details: { path } });
  }
  return file;
};

/** Moves the file at `source` to `target` (never over a file), as it is or as `change` makes it. */
const moveFile = (
  disk: Map<string, MemoryFile>,
  source: string,
  target: string,
  change: (file: MemoryFile) => MemoryFile = (file) => file,
): void => {
  const file = needIn(disk, source);
  refuseTaken(disk, target);
  disk.delete(source);
  disk.set(target, change(file));
};

/** Builds an empty in-memory disk; `moveIn` removes the source, nothing overwrites. */
export const makeMemoryFrameFiles = (): MemoryFrameFiles => {
  const disk = new Map<string, MemoryFile>();
  const removedFolders: string[] = [];
  const folders = new Set<string>();
  const base: Omit<MemoryFrameFiles, keyof Unpluggable> = {
    disk,
    removedFolders,
    makeFolder: (path) => {
      folders.add(path);
    },
    addImage: (path, info) => {
      disk.set(path, { info });
    },
    inspect: (path) =>
      Promise.try(() => {
        const { info } = needIn(disk, path);
        if (info === undefined) {
          throw new AppError('INVALID_INPUT', `${path} is not a readable image`);
        }
        return { hasAlpha: false, ground: 'white', ...info };
      }),
    inspectBytes: (bytes) => Promise.try(() => readFakeImage(bytes)),
    normalizeBytes: (bytes) => Promise.try(() => normalizeFakeImage(bytes)),
    normalizeFile: (path) => Promise.try(() => normalizeFakeFile(needIn(disk, path).bytes)),
    writeBytes: (path, bytes) =>
      Promise.try(() => {
        if (disk.has(path)) {
          throw new AppError('CONFLICT', `${path} exists`);
        }
        const info = pictureFacts(bytes);
        disk.set(path, info === undefined ? { bytes } : { info, bytes });
      }),
    exists: (path) => Promise.resolve(existsOn(disk, folders, path)),
    moveIn: (source, target) =>
      Promise.try(() => {
        moveFile(disk, source, target);
      }),
    cropIn: (source, target, box) =>
      Promise.try(() => {
        moveFile(disk, source, target, (file) => croppedFile(file, box));
      }),
    cropBytes: (bytes, box) => Promise.try(() => cropFakeImage(bytes, box)),
    resampleBytes: (bytes, size) => Promise.try(() => resampleFakeImage(bytes, size)),
    growBytes: (bytes, canvas) => Promise.try(() => growFakeImage(bytes, canvas)),
    maskBytes: (size, keep) => Promise.try(() => maskFakeImage(size, keep)),
    copyIn: (source, target, options) =>
      Promise.try(() => {
        const file = needIn(disk, source);
        if (options?.failIfExists === true) {
          refuseTaken(disk, target);
        }
        if (!disk.has(target)) {
          disk.set(target, file);
        }
      }),
    remove: (path) => {
      disk.delete(path);
      return Promise.resolve();
    },
    removeEmptyFolder: (path) => {
      const prefix = `${path.replace(/\\+$/, '')}\\`;
      const holds =
        [...disk.keys()].some((key) => key.startsWith(prefix)) ||
        [...folders].some((folder) => folder.startsWith(prefix));
      // as the real port: a folder that holds anything, or is not there (ENOENT), answers false and nothing is removed
      if (holds || !folders.has(path)) {
        return Promise.resolve(false);
      }
      folders.delete(path);
      removedFolders.push(path);
      return Promise.resolve(true);
    },
    removeTemps: (folder) => Promise.resolve(dropTemps(disk, folder)),
    writeText: (path, text) => {
      disk.set(path, { text });
      return Promise.resolve();
    },
    readText: (path) => Promise.resolve(disk.get(path)?.text),
  };
  return withVolumes(base);
};

/**
 * An in-memory `TrashDisk` over a `MemoryFrameFiles`' disk: a file's hash is that of its bytes, its text, or its image
 * facts' `sha256`; one volume is one drive letter; `list` gives the files below a folder and the folders that hold them.
 */
export const makeMemoryTrashDisk = (files: Pick<MemoryFrameFiles, 'disk'>): TrashDisk => ({
  sha256: (path) => {
    const file = files.disk.get(path);
    if (file === undefined) {
      return Promise.resolve(undefined);
    }
    const content = file.bytes ?? file.text;
    return Promise.resolve(
      content === undefined
        ? file.info?.sha256
        : createHash('sha256').update(content).digest('hex'),
    );
  },
  sameVolume: (a, b) =>
    Promise.resolve(a.slice(0, 2).toLowerCase() === b.slice(0, 2).toLowerCase()),
  list: (folder) => {
    const prefix = `${folder.replace(/\\+$/, '')}\\`;
    const below = [...files.disk.keys()].filter((path) => path.startsWith(prefix));
    const folders = new Set<string>();
    for (const path of below) {
      let parent = path.replace(/\\[^\\]*$/, '');
      while (parent.startsWith(prefix)) {
        folders.add(parent);
        parent = parent.replace(/\\[^\\]*$/, '');
      }
    }
    return Promise.resolve({ files: below, folders: [...folders] });
  },
});

/** Where the fakes' trash folders lie: the gallery `E:\gallery` (its trash `E:\gallery\_trash`) and the sessions' `E:\data\anonymous`. */
export const FAKE_TRASH_PLACES: TrashPlaces = {
  gallery: () => 'E:\\gallery',
  sessions: makeMemorySessionFolders(),
};
export { makeMemoryKeepJournal } from './keep-journal.ts';
export { makeMemoryAssets } from './memory-assets.ts';
