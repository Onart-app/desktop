import { fakeProject } from './fake-studio.ts';
import { fakeSettingsStudio, shareSettings } from './settings-studio.ts';

import { placeInRoot, rootOfFolders } from '@onart/contracts';

import type { StudioClient } from '../shared/api/index.ts';
import type { SettingsStudio } from './settings-studio.ts';
import type {
  FolderMoveInput,
  FolderMoveKind,
  FolderMoveStatus,
  GalleryMoveInput,
  GalleryMoveStatus,
  GalleryRoom,
  PathsSettingsPatch,
  Project,
} from '@onart/contracts';

/** A failure `settings.set` or `gallery.move` answers with, in the shape of the typed client's error. */
export interface FakePathError {
  /** The studio's code; `INVALID_INPUT` unless given. */
  code?: string;
  message?: string;
  /** The error's `data`: the studio's `details` (`{ key, reason, what }`, or `{ reason: 'low-disk', needBytes, freeBytes }`). */
  data?: unknown;
}

/** The gallery folder the studio would use when `paths.gallery` is unset. */
const DEFAULT_GALLERY = 'E:\\MyStudio\\data\\projects';

/** The engines' root the studio would name when `paths.engine` is unset. */
const DEFAULT_ENGINE = 'E:\\MyStudio\\engines';

/** A studio that also answers `settings.set` for `paths` and `gallery.status | move | room`, for tests of the «Теки» section. */
export interface FoldersStudio extends SettingsStudio {
  /** The `paths` patch of every `settings.set`, in order. */
  sets: PathsSettingsPatch[];
  /** The path of every `settings.openFolder`, in order. */
  opened: string[];
  /** Every `gallery.move` input, in order. */
  moves: GalleryMoveInput[];
  /** Every `folders.move` input (the models' and engine's moves), in order. */
  folderMoves: FolderMoveInput[];
  /** How many times `folders.cancel` was called. */
  cancels: number;
  /** What `folders.status` answers now (change it with `emitFolderMove` so the event follows). */
  folderStatus: FolderMoveStatus;
  /** Makes `status` the answer of `folders.status` and sends the `folders.move` event. */
  emitFolderMove: (status: FolderMoveStatus) => void;
  /** A running move of the models or engine folder: `filesDone` of `files` and `bytesDone` of `bytes`, in the folders of the last `folders.move`. */
  copyingFolder: (done: { filesDone: number; bytesDone: number }) => void;
  /** The last `folders.move` ends well: the folder in force and its setting are the target; sends the event and `settings.changed`. */
  finishFolderMove: (extra?: { stayed?: number }) => void;
  /** What `gallery.status` answers now (change it with `emitMove` so the event follows). */
  galleryStatus: GalleryMoveStatus;
  /** What `gallery.room` answers (the weight to move and the free room); the call is refused (no answer) while null. */
  room: GalleryRoom | null;
  /** How many times `gallery.status` was called. */
  statusCalls: () => number;
  /** The next `settings.set` is refused with this error (once). */
  refuseNextSet: (error: FakePathError) => void;
  /** The next `gallery.move` is refused with this error (once). */
  refuseNextMove: (error: FakePathError) => void;
  /** While true, `settings.set` stores the change but sends no `settings.changed`. */
  holdEvents: boolean;
  /** Makes `status` the answer of `gallery.status` and sends the `gallery.move` event. */
  emitMove: (status: GalleryMoveStatus) => void;
  /** A running copy: `filesDone` of `files` and `bytesDone` of `bytes`; the folders are the last `gallery.move`'s. */
  copying: (done: { filesDone: number; bytesDone: number }) => void;
  /** The move ends well: the rows moved, so the gallery in force and `paths.gallery` are the target; sends the event and `settings.changed`. */
  finishMove: (extra?: { defaultNotSaved?: true }) => void;
  /** Adds a project whose output root is `root` (`<gallery>\<slug>` by default) to `projects.list`. */
  addProject: (slug: string, root?: string) => Project;
  /** Changes the queue in `system.status` and sends `queue.status`. */
  setQueue: (patch: { running?: string | null; queued?: number; waitingGpu?: number }) => void;
  /** Sends the `settings.changed` event for the settings now stored. */
  emitChanged: () => void;
}

/** The size of the fake move: 1 240 files, 18,2GB, three projects. */
const FILES = 1240;
/** Bytes of the fake move. */
const BYTES = Math.round(18.2 * 1024 ** 3);

const failure = ({ code = 'INVALID_INPUT', message = 'refused', data }: FakePathError): Error =>
  Object.assign(new Error(message), { code, data });

/** Applies a `paths` patch the way the studio stores it: an empty string forgets the key. */
function applyPaths(studio: FoldersStudio, patch: PathsSettingsPatch): void {
  const paths: Record<string, string> = {};
  for (const [key, value] of Object.entries({ ...studio.settings.paths, ...patch })) {
    if (value !== undefined && value !== '') {
      paths[key] = value;
    }
  }
  studio.settings = { ...studio.settings, paths };
  // every folder is in force at once; the engine row names the root, which the fake takes for the folder typed
  const inForce = { ...studio.pathsInForce };
  inForce.gallery = paths.gallery ?? DEFAULT_GALLERY;
  inForce.engine = paths.engine ?? DEFAULT_ENGINE;
  if (paths.models !== undefined) {
    inForce.models = paths.models;
  }
  studio.pathsInForce = inForce;
}

/** The folder in force a move of `kind` leaves: the Onart folder is the one that holds the models and the engine. */
const inForceOf = (studio: FoldersStudio, kind: FolderMoveKind): string => {
  const { models, engine } = studio.pathsInForce;
  if (kind !== 'root') {
    return studio.pathsInForce[kind] ?? '';
  }
  return (models === undefined ? undefined : rootOfFolders(models, engine)) ?? '';
};

/** The settings a finished move of `kind` to `to` leaves: the Onart folder carries the models and the engine below it. */
const pathsAfter = (
  studio: FoldersStudio,
  kind: FolderMoveKind,
  to: string,
): PathsSettingsPatch => {
  if (kind !== 'root') {
    return { [kind]: to };
  }
  const { models, engine } = studio.pathsInForce;
  const root = inForceOf(studio, 'root');
  const moved = (path: string | undefined): string | undefined =>
    path === undefined ? undefined : placeInRoot(root, path, to);
  return { models: moved(models) ?? '', engine: moved(engine) ?? '' };
};

/** What the grafted procedures share: the refusals waiting and the counters. */
interface Inner {
  nextSet: FakePathError | null;
  nextMove: FakePathError | null;
  statusCalls: number;
}

/** A move's first state, as `gallery.move` answers it. */
const firstState = (
  studio: FoldersStudio,
  input: GalleryMoveInput,
): Extract<GalleryMoveStatus, { state: 'moving' }> => ({
  state: 'moving',
  from: input.from ?? studio.pathsInForce.gallery,
  to: input.to,
  phase: 'copying',
  files: FILES,
  filesDone: 0,
  bytes: BYTES,
  bytesDone: 0,
});

/** A models or engine move's first state, as `folders.move` answers it. */
const firstFolderState = (
  studio: FoldersStudio,
  input: FolderMoveInput,
): Extract<FolderMoveStatus, { state: 'moving' }> => ({
  state: 'moving',
  kind: input.kind,
  from: input.from ?? inForceOf(studio, input.kind),
  to: input.to,
  phase: 'copying',
  files: FILES,
  filesDone: 0,
  bytes: BYTES,
  bytesDone: 0,
  cancellable: true,
});

/** The acts of a test on the models' and engine's move: its events (`studio` is read when one is called). */
function folderMoveActs(
  studio: () => FoldersStudio,
  send: (type: string, data: unknown) => void,
): Pick<FoldersStudio, 'emitFolderMove' | 'copyingFolder' | 'finishFolderMove'> {
  const lastMove = (): FolderMoveInput =>
    studio().folderMoves.at(-1) ?? { kind: 'models', to: 'F:\\New' };
  return {
    emitFolderMove: (status) => {
      studio().folderStatus = status;
      send('folders.move', status);
    },
    copyingFolder: ({ filesDone, bytesDone }) => {
      studio().emitFolderMove({
        ...firstFolderState(studio(), lastMove()),
        filesDone,
        bytesDone,
      });
    },
    finishFolderMove: ({ stayed = 0 } = {}) => {
      const last = lastMove();
      const from = last.from ?? inForceOf(studio(), last.kind);
      applyPaths(studio(), pathsAfter(studio(), last.kind, last.to));
      studio().emitFolderMove({
        state: 'done',
        kind: last.kind,
        from,
        to: last.to,
        files: FILES,
        bytes: BYTES,
        stayed,
      });
      studio().emitChanged();
    },
  };
}

/** Grafts `folders.status | move | cancel | room` onto the studio's client groups. */
function foldersApi(studio: FoldersStudio, inner: Inner) {
  return {
    status: () => Promise.resolve(structuredClone(studio.folderStatus)),
    move: (input: FolderMoveInput) => {
      studio.folderMoves.push(structuredClone(input));
      if (inner.nextMove !== null) {
        const error = failure(inner.nextMove);
        inner.nextMove = null;
        return Promise.reject(error);
      }
      const first = firstFolderState(studio, input);
      studio.emitFolderMove(first);
      return Promise.resolve(structuredClone(first));
    },
    cancel: () => {
      studio.cancels += 1;
      return Promise.resolve(structuredClone(studio.folderStatus));
    },
    room: () =>
      studio.room === null
        ? Promise.reject(new Error('the studio cannot tell'))
        : Promise.resolve(structuredClone(studio.room)),
  };
}

/** Grafts `settings.set` (for `paths`) and `gallery.status | move` onto the studio's client. */
function graftClient(
  feed: SettingsStudio['gallery']['studio'],
  studio: FoldersStudio,
  inner: Inner,
): void {
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  const set = ({ paths = {} }: { paths?: PathsSettingsPatch }) => {
    studio.sets.push(structuredClone(paths));
    if (inner.nextSet !== null) {
      const error = failure(inner.nextSet);
      inner.nextSet = null;
      return Promise.reject(error);
    }
    applyPaths(studio, paths);
    if (!studio.holdEvents) {
      studio.emitChanged();
    }
    return Promise.resolve(structuredClone(studio.settings));
  };
  const move = (input: GalleryMoveInput) => {
    studio.moves.push(structuredClone(input));
    if (inner.nextMove !== null) {
      const error = failure(inner.nextMove);
      inner.nextMove = null;
      return Promise.reject(error);
    }
    const first = firstState(studio, input);
    studio.emitMove(first);
    return Promise.resolve(structuredClone(first));
  };
  const room = () =>
    studio.room === null
      ? Promise.reject(new Error('the studio cannot tell'))
      : Promise.resolve(structuredClone(studio.room));
  const status = () => {
    inner.statusCalls += 1;
    return Promise.resolve(structuredClone(studio.galleryStatus));
  };
  feed.client = {
    ...client,
    settings: {
      ...client.settings,
      set,
      openFolder: ({ path }: { path: string }) => {
        studio.opened.push(path);
        return Promise.resolve({ opened: true });
      },
    },
    gallery: { ...client.gallery, status, move, room },
    folders: { ...client.folders, ...foldersApi(studio, inner) },
    // the engine block of «Локальний рушій» holds the models' and the engine's folders: it draws once the engine's status is read
    environment: {
      ...client.environment,
      status: () =>
        Promise.resolve({
          state: 'installed',
          version: 'v0.40.0',
          lock: 'a'.repeat(64),
        }),
    },
    system: {
      ...client.system,
      hardware: () =>
        Promise.resolve({
          build: 'cu130',
          tier: 'good',
          budgetMb: null,
          device: null,
          warnings: [],
          facts: null,
          models: [],
        }),
    },
  } as unknown as StudioClient;
}

/** The copy and its end: the events a running move sends, moving the projects' rows like the studio does. */
function finishing(studio: FoldersStudio, feed: SettingsStudio['gallery']['studio']) {
  return (extra: { defaultNotSaved?: true } = {}): void => {
    const to = studio.moves.at(-1)?.to ?? 'F:\\New';
    const from = studio.pathsInForce.gallery;
    const lies = (project: Project): boolean =>
      project.outputRoot.win.toLowerCase().startsWith(`${from.toLowerCase()}\\`);
    const moved = feed.projects.filter(lies);
    feed.projects = feed.projects.map((project) =>
      lies(project)
        ? {
            ...project,
            outputRoot: { ...project.outputRoot, win: project.outputRoot.win.replace(from, to) },
          }
        : project,
    );
    // a default that could not be saved stays where it was: the gallery in force is still the old folder
    if (extra.defaultNotSaved === undefined) {
      applyPaths(studio, { gallery: to });
    }
    studio.emitMove({
      state: 'done',
      from,
      to,
      projects: moved.length,
      files: FILES,
      bytes: BYTES,
      stayed: 0,
      ...extra,
    });
    studio.emitChanged();
  };
}

/**
 * `fakeSettingsStudio` plus `settings.set` for the folders and `gallery.status | move`, over a studio whose gallery is
 * `E:\out` (the sandbox project lies in it). `settings.set` applies the patch and sends `settings.changed` unless
 * `holdEvents`; `gallery.move` answers `moving` (1 240 files, 18,2GB) and sends the event, then the test drives the
 * copy with `copying`, `emitMove` and `finishMove`. The engine home in force never changes: the studio reads it at start.
 */
export function fakeFoldersStudio(): FoldersStudio {
  const base = fakeSettingsStudio();
  const feed = base.gallery.studio;
  const inner: Inner = { nextSet: null, nextMove: null, statusCalls: 0 };
  let eventId = 900;
  const send = (type: string, data: unknown): void => {
    eventId += 1;
    feed.emit({ id: eventId, type, at: '2026-10-17T10:00:00.000Z', data });
  };
  const studio: FoldersStudio = {
    ...base,
    sets: [],
    opened: [],
    moves: [],
    folderMoves: [],
    cancels: 0,
    folderStatus: { state: 'idle' },
    ...folderMoveActs(() => studio, send),
    galleryStatus: { state: 'idle' },
    room: null,
    statusCalls: () => inner.statusCalls,
    refuseNextSet: (error) => {
      inner.nextSet = error;
    },
    refuseNextMove: (error) => {
      inner.nextMove = error;
    },
    holdEvents: false,
    emitMove: (status) => {
      studio.galleryStatus = status;
      send('gallery.move', status);
    },
    copying: ({ filesDone, bytesDone }) => {
      studio.emitMove({
        ...firstState(studio, { to: studio.moves.at(-1)?.to ?? 'F:\\New' }),
        filesDone,
        bytesDone,
      });
    },
    finishMove: (extra) => {
      finishing(studio, feed)(extra);
    },
    addProject: (slug, root) => {
      const added = {
        ...fakeProject(slug),
        outputRoot: { win: root ?? `${studio.pathsInForce.gallery}\\${slug}`, wsl: '/mnt/e/x' },
      };
      feed.projects.push(added);
      return added;
    },
    setQueue: (patch) => {
      const queue = { ...feed.status.queue, ...patch } as typeof feed.status.queue;
      feed.status = { ...feed.status, queue };
      send('queue.status', queue);
    },
    emitChanged: () => {
      send('settings.changed', structuredClone(studio.settings));
    },
  };
  shareSettings(studio, base);
  graftClient(feed, studio, inner);
  return studio;
}
