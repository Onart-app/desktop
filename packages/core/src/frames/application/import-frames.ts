import {
  AppError,
  DEFAULT_THREAD_SLUG,
  ImportRefusedSchema,
  pathPairFromWindows,
} from '@onart/contracts';

import { joinWindows, pickFreeName } from '../domain/frame-name.ts';
import { IMAGE_EXTENSION, uploadBaseName } from '../domain/upload-name.ts';
import { makeImportLock } from './import-lock.ts';
import { storeFrame } from './store-frame.ts';
import { requireProject } from '../../projects/index.ts';

import type { FrameFiles, FrameRepository, ImageInfo } from './ports.ts';
import type { ImportLock } from './import-lock.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { EnsureThread, ThreadRepository, TurnRepository } from '../../threads/index.ts';
import type {
  Author,
  Frame,
  FrameImportItem,
  FramesImportResult,
  ImportedSidecar,
  ImportRefusalReason,
  Project,
  ProjectId,
  Thread,
  ThreadId,
  Turn,
} from '@onart/contracts';

/** What `makeImportFrames` needs. */
export interface ImportFramesDeps {
  frames: FrameRepository;
  files: FrameFiles;
  turns: Pick<TurnRepository, 'insert'>;
  threads: Pick<ThreadRepository, 'findById'>;
  /** Makes the project's `main` thread when the call names none. */
  ensureThread: EnsureThread;
  projects: Pick<ProjectRepository, 'findById'>;
  ids: IdGen;
  clock: Clock;
  /** Gets `turn.created` once per call that adds frames, then `frame.created` per frame. */
  bus: EventBus;
  /** Shared with `projects.delete`; a lock of its own when absent. */
  lock?: ImportLock | undefined;
  /** The anonymous session's sealed files: a picture imported into its project is sealed. Absent: nothing is sealed. */
  session?: SessionPictures | undefined;
}

/** One file of an import: the name as sent and its bytes. */
export interface ImportFileInput {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Input of `ImportFrames`. */
export interface ImportFramesInput {
  readonly projectId: ProjectId;
  /** The thread the frames join; the project's `main` thread (ensured) when absent. */
  readonly threadId?: ThreadId | undefined;
  readonly author: Author;
  readonly files: readonly ImportFileInput[];
}

/** Answers `frames.import`: the user's own pictures become frames of a project. */
export type ImportFrames = (input: ImportFramesInput) => Promise<FramesImportResult>;

/** Longest `upload.name` the sidecar keeps (its schema's bound). */
const MAX_NAME = 255;

/** The refusal reason of a file `inspectBytes` rejected, or undefined when the error is something else. */
const refusalOf = (error: unknown): ImportRefusalReason | undefined => {
  if (!(error instanceof AppError) || error.code !== 'INVALID_INPUT') {
    return undefined;
  }
  const parsed = ImportRefusedSchema.safeParse(error.details);
  return parsed.success ? parsed.data.reason : undefined;
};

/** Everything one file of the call shares. */
interface Placement {
  readonly project: Project;
  readonly thread: Thread;
  readonly author: Author;
}

/** The project and thread a call imports into, checked. */
const placementOf = async (
  deps: ImportFramesDeps,
  input: ImportFramesInput,
): Promise<Placement> => {
  const project = requireProject(deps.projects, input.projectId);
  if (input.threadId === undefined) {
    const thread = await deps.ensureThread({ projectId: project.id, slug: DEFAULT_THREAD_SLUG });
    return { project, thread, author: input.author };
  }
  const thread = deps.threads.findById(input.threadId);
  if (thread?.projectId !== project.id) {
    throw new AppError('NOT_FOUND', `No thread ${input.threadId} in project ${project.id}`, {
      details: { threadId: input.threadId },
    });
  }
  return { project, thread, author: input.author };
};

/** The sidecar of a new imported frame: no generation fields, the upload mark instead. */
const sidecarBody = (
  place: Placement,
  entry: { id: Frame['id']; turnId: Turn['id']; createdAt: string; image: string; sidecar: string },
  file: ImportFileInput,
  info: ImageInfo,
): Omit<ImportedSidecar, 'sidecarVersion'> => ({
  origin: 'imported',
  id: entry.id,
  key: info.sha256,
  imageSha256: info.sha256,
  projectId: place.project.id,
  threadId: place.thread.id,
  turnId: entry.turnId,
  author: place.author,
  mode: 'import',
  width: info.width,
  height: info.height,
  transparent: info.hasAlpha,
  ground: info.ground,
  parentId: null,
  warnings: [],
  createdAt: entry.createdAt,
  files: { image: pathPairFromWindows(entry.image), sidecar: pathPairFromWindows(entry.sidecar) },
  upload: {
    name: file.name.slice(0, MAX_NAME) || 'upload',
    format: info.format,
    bytes: file.bytes.length,
  },
});

/**
 * Seals one picture of the anonymous session into its container, named by the frame's id (the upload's own name lives only
 * in the sealed document), and indexes it; `importTurn` makes the call's turn once the container is down.
 */
const addSealed = async (
  deps: ImportFramesDeps & { session: SessionPictures },
  place: Placement,
  importTurn: () => Turn['id'],
  upload: { file: ImportFileInput; info: ImageInfo },
): Promise<Frame> => {
  const { file, info } = upload;
  const id = deps.ids.next('frame');
  const container = joinWindows(
    place.project.outputRoot.win,
    `${id}.${IMAGE_EXTENSION[info.format]}`,
  );
  const body = sidecarBody(
    place,
    {
      id,
      turnId: importTurn(),
      createdAt: deps.clock.now().toISOString(),
      image: container,
      sidecar: container,
    },
    file,
    info,
  );
  return storeFrame(deps, container, body, {
    sealed: { session: deps.session, image: file.bytes },
  });
};

/** Writes one new file, its sidecar and its row; `importTurn` makes the call's turn once the bytes are down. */
const addFrame = async (
  deps: ImportFramesDeps,
  place: Placement,
  importTurn: () => Turn['id'],
  upload: { file: ImportFileInput; info: ImageInfo },
): Promise<Frame> => {
  const { file, info } = upload;
  const { frames, files, ids, clock, session } = deps;
  if (session?.isSession(place.project) === true) {
    return addSealed({ ...deps, session }, place, importTurn, upload);
  }
  const dir = place.project.outputRoot.win;
  const extension = IMAGE_EXTENSION[info.format];
  const name = await pickFreeName(
    uploadBaseName(file.name),
    async (candidate) =>
      frames.baseNameTaken(place.project.id, candidate) ||
      (await files.exists(joinWindows(dir, `${candidate}.${extension}`))) ||
      (await files.exists(joinWindows(dir, `${candidate}.json`))),
  );
  const image = joinWindows(dir, `${name}.${extension}`);
  const sidecar = joinWindows(dir, `${name}.json`);
  await files.writeBytes(image, file.bytes);
  const body = sidecarBody(
    place,
    {
      id: ids.next('frame'),
      turnId: importTurn(),
      createdAt: clock.now().toISOString(),
      image,
      sidecar,
    },
    file,
    info,
  );
  return storeFrame(deps, sidecar, body);
};

/** The call's import turn, made (and announced) on first use. */
const turnMaker = (deps: ImportFramesDeps, place: Placement): (() => Turn['id']) => {
  let made: Turn['id'] | undefined;
  return () => {
    if (made !== undefined) {
      return made;
    }
    const turn: Turn = {
      kind: 'import',
      id: deps.ids.next('turn'),
      projectId: place.project.id,
      threadId: place.thread.id,
      author: place.author,
      createdAt: deps.clock.now().toISOString(),
    };
    deps.turns.insert(turn);
    deps.bus.publish({ type: 'turn.created', data: turn });
    made = turn.id;
    return turn.id;
  };
};

/** One file's outcome: refused (the decoder said why), already there, or added. */
const importOne = async (
  deps: ImportFramesDeps,
  place: Placement,
  importTurn: () => Turn['id'],
  sent: ImportFileInput,
): Promise<FrameImportItem> => {
  let info: ImageInfo;
  let file = sent;
  try {
    file = { name: sent.name, bytes: await deps.files.normalizeBytes(sent.bytes) };
    info = await deps.files.inspectBytes(file.bytes);
  } catch (error) {
    const reason = refusalOf(error);
    if (reason === undefined) {
      throw error;
    }
    return { kind: 'refused', name: file.name, reason };
  }
  const existing = deps.frames.findActiveByKey(place.project.id, info.sha256);
  if (existing !== undefined) {
    return { kind: 'existing', name: file.name, frame: existing };
  }
  const frame = await addFrame(deps, place, importTurn, { file, info });
  deps.bus.publish({ type: 'frame.created', data: frame });
  return { kind: 'added', name: file.name, frame };
};

/**
 * Builds the `frames.import` use case. Imports run one at a time studio-wide, so the
 * dedupe is exact. Per file, in order: the bytes are sniffed and fully decoded (a refusal is the file's own
 * `refused` item and the others go on); the sha256 of the bytes is the frame's key, so the same file again
 * answers the project's active frame (`existing`; a trashed copy does not count); else the bytes are
 * written as they came (a TIFF, an AVIF or a still GIF as the PNG made of it) to `<root>\<sanitized name>.<ext>` (`_v2`, `_v3` on a clash with a frame or a file),
 * the first added frame of the call makes the call's `import` turn (`turn.created`), then the sidecar is
 * written, the frame indexed (`active`, `origin: 'imported'`, `mode: 'import'`) and `frame.created`
 * published. A call that adds nothing makes no turn. Into the anonymous session's project the bytes are sealed into one
 * container named by the frame's id instead, with no file name from the upload on disk.
 * @throws {AppError} `NOT_FOUND` for an unknown project, or a thread that is not the project's (also when the
 * project was deleted while the call waited for the lock); `INTERNAL` or the disk's error when writing a file
 * fails: the items before it stay (they are real frames with events), nothing is deleted.
 */
export const makeImportFrames = (deps: ImportFramesDeps): ImportFrames => {
  const lock = deps.lock ?? makeImportLock();
  const run = async (input: ImportFramesInput): Promise<FramesImportResult> => {
    const place = await placementOf(deps, input);
    const importTurn = turnMaker(deps, place);
    const items: FrameImportItem[] = [];
    for (const file of input.files) {
      items.push(await importOne(deps, place, importTurn, file));
    }
    const added = items.find((item) => item.kind === 'added');
    return { turnId: added === undefined ? null : added.frame.turnId, items };
  };
  return (input) => lock.run(input.projectId, () => run(input));
};
