import { AppError, cardIdOf, isMainFrame } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';

import type { FrameRepository } from './ports.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { Author, Frame, FrameId, Project } from '@onart/contracts';

/** The ids without repeats, in order. */
export const unique = (ids: readonly FrameId[]): FrameId[] => [...new Set(ids)];

/** What the session test reads: the workspace a project belongs to. */
type SessionLookup = Pick<WorkspaceRepository, 'findById'>;

/** Tells whether `project` is the anonymous session's (its workspace is of kind `anonymous`). */
export const isSessionProject = (
  workspaces: SessionLookup,
  project: Pick<Project, 'workspaceId'> | undefined,
): boolean =>
  project !== undefined && workspaces.findById(project.workspaceId)?.kind === 'anonymous';

/** Tells whether the frame's project belongs to the anonymous session. */
export const inSession = (
  {
    projects,
    workspaces,
  }: {
    projects: Pick<ProjectRepository, 'findById'>;
    workspaces: SessionLookup;
  },
  frame: Frame,
): boolean => isSessionProject(workspaces, projects.findById(frame.projectId));

/** The refusal for an id that names no frame. */
const unknownFrame = (id: FrameId): AppError =>
  new AppError('NOT_FOUND', `No frame ${id}`, { details: { id } });

/** The frame `id`. @throws {AppError} `NOT_FOUND` for an unknown id. */
export const needFrame = (frames: Pick<FrameRepository, 'findById'>, id: FrameId): Frame => {
  const frame = frames.findById(id);
  if (frame === undefined) {
    throw unknownFrame(id);
  }
  return frame;
};

/**
 * The refusal of an act on a frame of the anonymous session: the user's window is told what it is (`refusal`, a `CONFLICT`), an
 * agent's call (any author but `user`) is answered as for an id that names no frame, so nothing tells it the session exists.
 */
const sessionRefusal = (
  author: Author | undefined,
  id: FrameId,
  refusal: () => AppError,
): AppError => (author === undefined || author === 'user' ? refusal() : unknownFrame(id));

/**
 * The frame `frames.crop` acts on, the first check of every part of it, before any rectangle, model or mode is judged: the frame
 * exists, is active and is not of the anonymous session, whose pictures are sealed.
 * @throws {AppError} `NOT_FOUND` for an unknown id and, for an agent, a frame of the session; `INVALID_INPUT` for a frame that is not
 * active; `CONFLICT` (`session`) for the user's crop of a session frame.
 */
export const needCropSource = (
  deps: Parameters<typeof inSession>[0] & { frames: Pick<FrameRepository, 'findById'> },
  id: FrameId,
  author: Author | undefined,
): Frame => {
  const source = needFrame(deps.frames, id);
  assertActiveFrame(source);
  if (inSession(deps, source)) {
    throw sessionRefusal(author, source.id, () =>
      conflictRefusal(
        'session',
        'A frame of the anonymous session is not cropped: its pictures are sealed',
        { ids: [source.id] },
      ),
    );
  }
  return source;
};

/** The distinct frames of `ids`, in request order. @throws {AppError} `NOT_FOUND` for the first unknown id (nothing was changed yet). */
export const needFrames = (frames: FrameRepository, ids: readonly FrameId[]): Frame[] =>
  unique(ids).map((id) => needFrame(frames, id));

/**
 * The frame that carries the marks and the place of `frame`'s card: the frame itself when it is the main, else its
 * card's main. A card with no main row leaves the frame as it is.
 */
export const markedFrame = (frames: Pick<FrameRepository, 'versionsOf'>, frame: Frame): Frame =>
  isMainFrame(frame) ? frame : (frames.versionsOf(cardIdOf(frame)).find(isMainFrame) ?? frame);

/**
 * The ids of the frames that carry the marks of the cards of `ids`, each once, in order: a vote, a favourite, a comment or a place
 * naming a version acts on its card's main. @throws {AppError} `NOT_FOUND` for the first unknown id.
 */
export const markedIds = (frames: FrameRepository, ids: readonly FrameId[]): FrameId[] =>
  unique(needFrames(frames, ids).map((frame) => markedFrame(frames, frame).id));

/**
 * Refuses an act only active frames take (a place, a copy) when one of `named` is not active; `why` ends the message.
 * @throws {AppError} `INVALID_INPUT` with `details.id` and `details.status` of the first such frame.
 */
export const refuseInactive = (named: readonly Frame[], why: string): void => {
  const dead = named.find((frame) => frame.status !== 'active');
  if (dead !== undefined) {
    throw new AppError('INVALID_INPUT', `Frame ${dead.id} is not active: ${why}`, {
      details: { id: dead.id, status: dead.status },
    });
  }
};

/**
 * Refuses a frame that is not active: in the trash ("restore it first") or deleted for good (nothing to restore, so no hint that
 * sends the caller after it). For a request that reads the frame's picture.
 * @throws {AppError} `INVALID_INPUT` with `details.frameId` and `details.status` (`trashed` or `purged`: the window tells a frame
 * deleted for good from one in the trash by it).
 */
export const assertActiveFrame = (frame: Frame): void => {
  if (frame.status === 'active') {
    return;
  }
  const reason =
    frame.status === 'trashed'
      ? `Frame ${frame.id} is in the trash; restore it first`
      : `Frame ${frame.id} was deleted for good`;
  throw new AppError('INVALID_INPUT', reason, {
    details: { frameId: frame.id, status: frame.status },
  });
};

/**
 * Refuses a vote, a favourite, a collection or a trash on a frame of the anonymous session, before any frame changes: its
 * frames live in a database of their own, which keeps no mark of the user's.
 * @throws {AppError} `NOT_FOUND` for an unknown frame, and for a session frame when `author` is an agent; `CONFLICT`
 * (`details.reason: 'anonymous'`) for a session frame when the user acts.
 */
export const refuseInSession = (
  deps: {
    frames: FrameRepository;
    projects: Pick<ProjectRepository, 'findById'>;
    workspaces: SessionLookup;
  },
  ids: readonly FrameId[],
  author?: Author,
): void => {
  const found = needFrames(deps.frames, ids).find((frame) => inSession(deps, frame));
  if (found !== undefined) {
    throw sessionRefusal(author, found.id, () =>
      conflictRefusal(
        'anonymous',
        'The anonymous session takes no votes, favourites, collections or trash',
        { id: found.id },
      ),
    );
  }
};
