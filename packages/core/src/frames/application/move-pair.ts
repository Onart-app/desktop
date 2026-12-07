import {
  cardIdOf,
  FrameSidecarSchema,
  isMainFrame,
  pathPairFromWindows,
  SIDECAR_VERSION,
} from '@onart/contracts';

import { joinWindows, pickFreeName } from '../domain/frame-name.ts';
import { holdsAnyRoot } from '../domain/project-folders.ts';
import { isSealedFrame } from '../domain/session-frame.ts';
import { conflictRefusal } from '../../system/index.ts';
import { makeVolumeCheck } from './volumes.ts';

import type { CardPlace, FrameFiles, FrameRepository, TrashMoveTarget } from './ports.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Frame, FrameId, Project } from '@onart/contracts';

/** The sidecar text of a frame: its row without the index fields (status, vote, favourite, comment), as `storeFrame` writes it. */
export const sidecarText = (frame: Frame): string =>
  `${JSON.stringify(FrameSidecarSchema.parse({ sidecarVersion: SIDECAR_VERSION, ...frame }), null, 2)}\n`;

/** The file name without folders and extension. */
export const baseNameOf = (path: string): string =>
  (path.split('\\').at(-1) ?? '').replace(/\.[^.]+$/, '');

/** The extension with its dot (`.png`), or empty. */
export const extensionOf = (path: string): string => /\.[^.\\]+$/.exec(path)?.[0] ?? '';

/** The sidecar path beside an image (its name with `.json`). */
export const sidecarBeside = (image: string): string =>
  `${image.slice(0, image.length - extensionOf(image).length)}.json`;

/** The `id` a sidecar's text names, or `undefined` when it names none (not JSON, no string `id`). */
const idOfSidecar = (text: string | undefined): string | undefined => {
  try {
    const parsed: unknown = JSON.parse(text ?? '');
    return typeof parsed === 'object' &&
      parsed !== null &&
      'id' in parsed &&
      typeof parsed.id === 'string'
      ? parsed.id
      : undefined;
  } catch {
    return undefined; // not JSON: it names no frame, so it is not ours
  }
};

/** True when the sidecar at `path` names the frame `id`. */
export const namesFrame = async (
  files: Pick<FrameFiles, 'readText'>,
  path: string,
  id: string,
): Promise<boolean> => idOfSidecar(await files.readText(path)) === id;

/** The message of a caught error, for the log and the report. */
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Hears what a move leaves behind for the user (a file left in its old place); the composition root logs it. */
export type MoveWarn = (message: string, details: Record<string, unknown>) => void;

/** The frame without `trashedFrom` and `trashedAt`: what a restored frame is. */
export const withoutTrashedFrom = (frame: Frame): Frame => {
  const next = { ...frame };
  delete next.trashedFrom;
  delete next.trashedAt;
  return next;
};

/**
 * What `freePair` is told besides where to look: which names are taken beyond the files lying there, the name to start from,
 * and which image already lying there is the frame's own (`adopt`).
 */
interface FreePairRules {
  readonly taken?: (name: string) => boolean;
  readonly baseName?: string;
  /** Whether the file at this image path holds the frame's own bytes: such a name is the pair, not a clash. */
  readonly adopt?: (image: string) => Promise<boolean>;
}

/**
 * The image and sidecar paths of a free base name in `folder`: `taken` says whether a name is used beyond the two files
 * lying there (a frame row of the target, a name chosen earlier in the same plan). The PNG and its sidecar share the name,
 * which starts from `baseName` (the frame's own file name unless the caller names another, as a frame kept from the
 * anonymous session does). A name whose image lies there is a clash, unless `adopt` says the file is the frame's own (a move
 * that crashed after the file moved and before the row followed): that name is returned, for the caller to take as it is.
 */
export const freePair = async (
  files: Pick<FrameFiles, 'exists'>,
  folder: string,
  frame: Frame,
  {
    taken = () => false,
    baseName = baseNameOf(frame.files.image.win),
    adopt = () => Promise.resolve(false),
  }: FreePairRules = {},
): Promise<TrashMoveTarget> => {
  const extension = extensionOf(frame.files.image.win);
  const name = await pickFreeName(baseName, async (candidate) => {
    if (taken(candidate)) {
      return true;
    }
    const image = joinWindows(folder, `${candidate}${extension}`);
    if (await files.exists(image)) {
      return !(await adopt(image));
    }
    return files.exists(joinWindows(folder, `${candidate}.json`));
  });
  return {
    image: joinWindows(folder, `${name}${extension}`),
    sidecar: joinWindows(folder, `${name}.json`),
  };
};

/**
 * Whether a frame other than `frame` may name the file `name` in the target's root: a project whose root holds that root may
 * have a row of this name (two projects may share a root). A name is unique per project, so in the frame's own project its
 * own name is the frame itself.
 */
const namedByAnother = (
  { projects, frames }: Pick<LeftoverDeps, 'projects' | 'frames'>,
  frame: Frame,
  target: Project,
  name: string,
): boolean =>
  projects
    .list()
    .filter(
      (other) =>
        other.id !== target.id &&
        holdsAnyRoot(other.outputRoot.win, [target.outputRoot.win]) &&
        !(other.id === frame.projectId && name === baseNameOf(frame.files.image.win)),
    )
    .some((other) => frames.baseNameTaken(other.id, name));

/** What `isCrashLeftover` reads. */
interface LeftoverDeps {
  readonly files: Pick<FrameFiles, 'exists' | 'readText' | 'inspect'>;
  readonly frames: Pick<FrameRepository, 'baseNameTaken'>;
  readonly projects: Pick<ProjectRepository, 'list'>;
}

/**
 * Whether the image lying at `image` in the target is what a crashed move of this frame left there (the `adopt` of `freePair`):
 * no other frame may name it (two rows on one file: a purge of either would take it from the other), a sidecar beside it names
 * this frame (it is written over), and the file holds the frame's own bytes (an unreadable file does not).
 */
export const isCrashLeftover = async (
  deps: LeftoverDeps,
  frame: Frame,
  target: Project,
  image: string,
): Promise<boolean> => {
  const { files } = deps;
  const sidecar = sidecarBeside(image);
  if (
    namedByAnother(deps, frame, target, baseNameOf(image)) ||
    ((await files.exists(sidecar)) && !(await namesFrame(files, sidecar, frame.id)))
  ) {
    return false;
  }
  return (await files.inspect(image).catch(() => undefined))?.sha256 === frame.imageSha256;
};

/**
 * A `freePair` test for a trash folder: a base name is taken while `names` (`FrameRepository.trashedNames`, plus the
 * targets the caller chose since it read them) holds its image or sidecar in `folder`, also when the user deleted that file, so purging that row never removes another frame's files.
 */
export const namedInTrash =
  (names: ReadonlySet<string>, folder: string, frame: Frame) =>
  (name: string): boolean =>
    names.has(joinWindows(folder, `${name}${extensionOf(frame.files.image.win)}`).toLowerCase()) ||
    names.has(joinWindows(folder, `${name}.json`).toLowerCase());

/** Adds a chosen target's two paths to `names`, so the next name picked in the same call passes it by. */
export const reserveNames = (names: Set<string>, to: TrashMoveTarget): void => {
  names.add(to.image.toLowerCase()).add(to.sidecar.toLowerCase());
};

/** `next` with its files at `to`. */
export const placedAt = (next: Frame, to: TrashMoveTarget): Frame => ({
  ...next,
  files: { image: pathPairFromWindows(to.image), sidecar: pathPairFromWindows(to.sidecar) },
});

/**
 * Puts the files back after a failure: the moved ones return, the old sidecar gets its old text again. Never throws.
 * @returns whether every file is back (the journal of the move is cleared only then)
 */
const undoMoves = async (
  files: FrameFiles,
  frame: Frame,
  moved: readonly (readonly [from: string, to: string])[],
): Promise<boolean> => {
  let back = true;
  for (const [from, to] of [...moved].reverse()) {
    // best effort: the caller's error is what the user hears; a file that will not go back is still in one place
    await files.moveIn(to, from).catch(() => {
      back = false;
    });
  }
  if (moved.some(([from]) => from === frame.files.sidecar.win)) {
    await files.writeText(frame.files.sidecar.win, sidecarText(frame)).catch(() => {
      back = false;
    });
  }
  return back;
};

/** Warns about a file the move left in the old place (a cross-drive move copies, then unlinks and may fail). */
const warnLeftovers = async (files: FrameFiles, warn: MoveWarn | undefined, frame: Frame) => {
  for (const path of [frame.files.image.win, frame.files.sidecar.win]) {
    if (await files.exists(path).catch(() => false)) {
      warn?.('a moved frame left a file in its old place', { frameId: frame.id, path });
    }
  }
};

/**
 * Whether the sidecar moves: it lies in the old place, and the target holds none already (`adopted`: a crashed move put it
 * there, and the caller found it names this frame, so the text written over it replaces only the frame's own).
 */
const sidecarMoves = async (
  files: Pick<FrameFiles, 'exists'>,
  { frame, to, adopted }: { frame: Frame; to: TrashMoveTarget; adopted: boolean },
): Promise<boolean> =>
  (await files.exists(frame.files.sidecar.win)) && !(adopted && (await files.exists(to.sidecar)));

/** What a file move stands on: the disk, and the rows that journal it. */
export interface MoveDeps {
  readonly files: FrameFiles;
  readonly frames: Pick<FrameRepository, 'markMove' | 'pendingMove'>;
}

/** The message of `refuseUnsettled` by its reason. */
const UNSETTLED_TEXT = {
  unsettled: (id: FrameId) =>
    `The files of frame ${id} are being put back: try again when the start has settled it`,
  unreachable: (id: FrameId) =>
    `The files of frame ${id} are being put back: a drive is not there, try again when it is`,
  unreadable: (id: FrameId) =>
    `The files of frame ${id} are being put back: a drive could not be read, try again when it can`,
} as const;

/**
 * Refuses a move of a frame whose row still records an earlier move to take back (`from`): its files may lie in two places, and
 * a new mark would erase what the next start needs to find them. The start clears it once the drives are there: `unsettled` while
 * every drive of the mark is there, `unreachable` while one is not, `unreadable` while one did not answer.
 * @throws {AppError} `CONFLICT` (`details.reason: 'unsettled'`, `'unreachable'` or `'unreadable'`, `ids`).
 */
const refuseUnsettled = async (
  {
    files,
    frames,
  }: { files: Pick<FrameFiles, 'exists'>; frames: Pick<FrameRepository, 'pendingMove'> },
  frame: Pick<Frame, 'id'>,
): Promise<void> => {
  const move = frames.pendingMove(frame.id);
  const from = move?.from;
  if (move === undefined || from === undefined) {
    return;
  }
  const isThere = makeVolumeCheck(files);
  const paths = [move.to.image, move.to.sidecar, from.image, from.sidecar];
  const states = new Set(await Promise.all(paths.map(isThere)));
  const reason = states.has('unreadable')
    ? 'unreadable'
    : states.has('absent')
      ? 'unreachable'
      : 'unsettled';
  throw conflictRefusal(reason, UNSETTLED_TEXT[reason](frame.id), { ids: [frame.id] });
};

/** Writes the journal of a move, or clears it (`undefined`); a failure changes nothing the caller can still fix, so it is not passed on. */
const journal = (
  frames: Pick<FrameRepository, 'markMove'>,
  id: FrameId,
  move: { to: TrashMoveTarget; from: TrashMoveTarget } | undefined,
): void => {
  try {
    frames.markMove(id, move);
  } catch {
    // the row is gone or unwritable: the failure that brought us here is what the caller hears
  }
};

/**
 * Moves one frame's PNG to `to.image` and its sidecar (when it is there) to `to.sidecar`, writes the sidecar of `next`
 * there (so its `files` and `trashedFrom` always tell the truth), then runs `commit` (the row's write). Nothing is
 * deleted or overwritten; any failure, `commit`'s too, moves the files back and is passed on. A file the move left in its
 * old place (a cross-drive copy whose unlink failed) is told to `warn`. With `imageGone` the image (which the caller found
 * missing) is not moved: the row alone then names where it would lie. With `adopted` the target already holds the image (a
 * move that crashed after the file moved, `freePair`'s `adopt`): it is not moved again, nor a sidecar over one lying there.

 * The row records the move (`from` and `to`) before the first file moves, and the statement that `commit` writes clears it:
 * a crash in between leaves the mark, and the next start puts the files back (`makeReconcileMoves`). A failure marks again
 * before it moves the files back (the revert of the row cleared the mark) and clears it only once every file is back.
 * @returns `next` placed at `to`
 * @throws {AppError} `CONFLICT` (`details.reason: 'anonymous'`) for a frame of the anonymous session: its one file is
 * a sealed container that a move by path would strand as ciphertext in a project; it leaves the session by `keepSealed`.
 * `CONFLICT` (`unsettled`) for a frame whose earlier move still waits to be put back (`refuseUnsettled`).
 */
export const movePair = async (
  { files, frames }: MoveDeps,
  {
    frame,
    to,
    next,
    warn,
    imageGone = false,
    adopted = false,
  }: {
    readonly frame: Frame;
    readonly to: TrashMoveTarget;
    readonly next: Frame;
    readonly warn?: MoveWarn | undefined;
    readonly imageGone?: boolean | undefined;
    readonly adopted?: boolean | undefined;
  },
  commit: (placed: Frame) => void,
): Promise<Frame> => {
  if (isSealedFrame(frame)) {
    throw conflictRefusal(
      'anonymous',
      'A frame of the anonymous session cannot be moved by its file',
      {
        id: frame.id,
      },
    );
  }
  await refuseUnsettled({ files, frames }, frame);
  const placed = placedAt(next, to);
  const from: TrashMoveTarget = {
    image: frame.files.image.win,
    sidecar: frame.files.sidecar.win,
  };
  const moved: [from: string, to: string][] = [];
  frames.markMove(frame.id, { to, from });
  try {
    if (!imageGone && !adopted) {
      await files.moveIn(frame.files.image.win, to.image);
      moved.push([frame.files.image.win, to.image]);
    }
    if (await sidecarMoves(files, { frame, to, adopted })) {
      await files.moveIn(frame.files.sidecar.win, to.sidecar);
      moved.push([frame.files.sidecar.win, to.sidecar]);
    }
    await files.writeText(to.sidecar, sidecarText(placed));
    commit(placed);
  } catch (error) {
    journal(frames, frame.id, { to, from }); // a row put back by the caller's revert cleared it
    if (await undoMoves(files, frame, moved)) {
      journal(frames, frame.id, undefined);
    }
    throw error;
  }
  await warnLeftovers(files, warn, frame);
  return placed;
};

/**
 * Writes a relocated frame's row, then announces its twin turn (`announce` inserts it): the turn follows the row, so a row that
 * cannot be written leaves no empty group head behind. A turn that cannot be inserted puts the row back as it was (also across
 * the two databases, where the frame is re-inserted in the session's and dropped from the studio's) and passes the error on.
 */
export const relocateThenAnnounce = (
  frames: Pick<FrameRepository, 'relocate'>,
  { from, to, announce, card }: { from: Frame; to: Frame; announce: () => void; card?: CardPlace },
): void => {
  frames.relocate(to, card);
  try {
    announce();
  } catch (error) {
    // a row that took a card in the forward call returns to the one it had
    frames.relocate(
      from,
      card === undefined ? undefined : { id: cardIdOf(from), main: isMainFrame(from) },
    );
    throw error;
  }
};
