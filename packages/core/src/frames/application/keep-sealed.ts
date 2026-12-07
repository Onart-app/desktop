import { createHash } from 'node:crypto';

import { cardIdOf, isMainFrame } from '@onart/contracts';

import { PREVIEW_SIZES } from '../domain/preview.ts';
import { sessionPreviewName } from '../domain/session-frame.ts';
import { assertBelow } from '../domain/trash-path.ts';
import { joinWindows } from '../domain/frame-name.ts';
import { cardRowsOf, heirOf } from './card-acts.ts';
import { keptBaseName } from './kept-name.ts';
import { placedAt, relocateThenAnnounce, sidecarText } from './move-pair.ts';
import { landing } from './relocate-landing.ts';
import { passMainTo } from './set-main.ts';

import type { Place } from './relocate-landing.ts';
import type { RelocationBase, RelocationEnv } from './relocate-frames.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { CardId, Frame, Project } from '@onart/contracts';

/**
 * The session's copies of a kept frame: its container, proven below its project's root, and its sealed previews, proven below
 * the previews folder. Proven before anything is written, so a bad path stops the keep while nothing has changed.
 * @throws {AppError} `INTERNAL` for a path that is not below its folder.
 */
const sessionCopiesOf = (session: SessionPictures, project: Project, frame: Frame): string[] => [
  assertBelow(project.outputRoot.win, frame.files.image.win),
  ...PREVIEW_SIZES.map((size) => {
    const folder = session.previewsRoot(project);
    return assertBelow(folder, joinWindows(folder, sessionPreviewName(frame.id, size)));
  }),
];

/**
 * The card a frame kept from the anonymous session takes: it is kept alone, the rest of its card stays in the
 * session, so a frame that shares its card, or holds a card it is not the root of, gets a fresh one (an id of ours, nothing of the
 * session). A frame alone in its own card keeps it: `undefined`.
 */
const keptCard = (base: RelocationBase, frame: Frame): CardId | undefined =>
  cardIdOf(frame) === frame.id && cardRowsOf(base.frames, frame).length <= 1
    ? undefined
    : base.ids.next('card');

/** Takes a frame out of its card in the session into `card`: a main hands the card that stays to its heir (`heirOf`) first. */
const leaveSessionCard = (base: RelocationBase, frame: Frame, card: CardId): void => {
  const row = base.frames.findById(frame.id) ?? frame;
  const heir = isMainFrame(row) ? heirOf(cardRowsOf(base.frames, row), row, new Set()) : undefined;
  if (heir !== undefined) {
    passMainTo(base, heir.id);
  }
  base.frames.leaveCard(row.id, card);
};

/**
 * The row of a frame kept from the anonymous session: with no job link (its job goes with the session), the card it left (`card`,
 * none when it was alone in its own) and, when its parent is still in the session, no parent. Nothing of the session stays in the
 * target's rows even as an id.
 */
const keptFrame = (
  base: RelocationBase,
  session: SessionPictures,
  next: Frame,
  card: CardId | undefined,
): Frame => {
  const row: Frame = { ...next };
  delete row.jobId;
  delete row.main;
  delete row.versionCount;
  if (card === undefined) {
    delete row.cardId;
  } else {
    row.cardId = card;
  }
  const parent = row.parentId === null ? undefined : base.frames.findById(row.parentId);
  if (parent !== undefined && session.isSession(base.projects.findById(parent.projectId))) {
    row.parentId = null;
  }
  return row;
};

/** A frame of the anonymous session on its way out, its picture already opened in memory. */
export interface OpenedKeep {
  readonly session: SessionPictures;
  readonly project: Project;
  readonly image: Uint8Array;
}

/**
 * Opens a frame leaving the anonymous session, before its turn's refs are imported plain into the target: a container that
 * cannot be opened refuses the keep while nothing has left the session. Undefined for a frame of a normal project.
 * @throws {AppError} as `SessionPictures.read`.
 */
export const openKeep = async (
  { base }: RelocationEnv,
  frame: Frame,
): Promise<OpenedKeep | undefined> => {
  const { session } = base;
  const project = base.projects.findById(frame.projectId);
  if (project === undefined || session?.isSession(project) !== true) {
    return undefined;
  }
  const { image } = await session.read(frame.files.image.win);
  return { session, project, image };
};

/**
 * Keeps a frame of the anonymous session: its opened picture is written plain under a free name in the target root with
 * a sidecar, the row is re-indexed there, and only then do the session's copies go (the container and its sealed previews). A
 * failure removes what was just written and leaves the container as it was. The written name is the one the frame would have had
 * just made (`keptBaseName`), not its id: `movePair`'s twin for a sealed frame, which a move by path would strand as ciphertext.
 * The keep records its places (`KeepJournal`) before the first file is written and clears them once the row stands (or the files
 * are taken back): the session ends with the studio, so a crash in between leaves a picture no row names, and that picture is
 * the only readable copy; the next start finishes the keep from its sidecar (`settleKeeps`).
 */
export const keepSealed = async (
  env: RelocationEnv,
  { session, project: source, image }: OpenedKeep,
  frame: Frame,
  place: Place,
): Promise<Frame> => {
  const { base, deps } = env;
  const { files } = base;
  await base.previews?.settled(frame.id);
  const copies = sessionCopiesOf(session, source, frame);
  const { to, next } = await landing(base, frame, place, {
    baseName: keptBaseName({ frames: base.frames, short: deps.short }, frame),
  });
  const card = keptCard(base, frame);
  const placed = placedAt(keptFrame(base, session, next, card), to);
  const written: string[] = [];
  deps.keeps.record({
    frameId: frame.id,
    root: place.target.outputRoot.win,
    image: to.image,
    sidecar: to.sidecar,
    sha256: createHash('sha256').update(image).digest('hex'),
  });
  try {
    // the sidecar first: a picture that lies whole after a crash always has the sidecar its row is finished from (`settleKeeps`)
    await files.writeText(to.sidecar, sidecarText(placed));
    written.push(to.sidecar);
    await files.writeBytes(to.image, image);
    written.push(to.image);
    if (card !== undefined) {
      // the last step before the row moves: a keep that failed earlier leaves the card as it was
      leaveSessionCard(base, frame, card);
    }
    relocateThenAnnounce(base.frames, { from: frame, to: placed, announce: place.announce });
  } catch (error) {
    await takeBackWritten(env, place, { frame, written });
    throw error;
  }
  try {
    deps.keeps.clear(frame.id);
  } catch {
    // the row stands: a record left is cleared at the next start, which finds the row and removes nothing
  }
  for (const path of copies) {
    await files.remove(path).catch(() => {
      deps.warn?.('a kept frame left a file in the session', { frameId: frame.id, path });
    });
  }
  return placed;
};

/**
 * Removes what a failed keep wrote and, once nothing of it is left, clears its record. Best effort: the caller's error is what
 * the user hears; a file that will not go stays where it was just written, with its record, for the next start.
 */
const takeBackWritten = async (
  { base, deps }: RelocationEnv,
  place: Place,
  { frame, written }: { frame: Frame; written: readonly string[] },
): Promise<void> => {
  const gone = await Promise.all(
    written.map((path) =>
      base.files.remove(assertBelow(place.target.outputRoot.win, path)).then(
        () => true,
        () => false,
      ),
    ),
  );
  if (gone.every(Boolean)) {
    try {
      deps.keeps.clear(frame.id);
    } catch {
      // a record left finds no file at the next start
    }
  }
};
