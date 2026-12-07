import { pathPairFromWindows } from '@onart/contracts';

import { requireProject } from '../../projects/index.ts';
import { joinWindows, pickFreeName } from '../domain/frame-name.ts';
import { assertBelow } from '../domain/trash-path.ts';
import { keptBaseName } from './kept-name.ts';
import { extensionOf } from './move-pair.ts';

import type { GetFrame } from './get-frame.ts';
import type { KeptNames } from './kept-name.ts';
import type { FrameFiles } from './ports.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { FrameId, PathPair } from '@onart/contracts';

/** What `makeDragFile` needs. */
export interface DragFileDeps {
  getFrame: GetFrame;
  projects: Pick<ProjectRepository, 'findById'>;
  /** The session's sealed files: they tell a session frame by its project and open its container. */
  session: SessionPictures;
  /** `exists` and `writeBytes` make the drag file, a new file and never an overwrite; `remove` takes back one the session's end overtook. */
  files: Pick<FrameFiles, 'exists' | 'writeBytes' | 'remove'>;
  /** Names the file as the frame would be named if it were kept. */
  names: KeptNames;
}

/** Answers `frames.dragFile`: the file an OS drag of the frame hands out. */
export type DragFile = (input: { id: FrameId }) => Promise<{ path: PathPair }>;

/**
 * Builds `frames.dragFile`: the file the shell drags out of the window. A frame of a normal project is its
 * own file. A frame of the anonymous session is a sealed container no drop target can read, so its opened picture is written
 * plain under `S/drag/`, named as the kept frame would be, and that path answered; a repeated drag of the same frame reuses the
 * file. The file lives until the session's end, which removes `S` (a drop target may read it after the drop), and the start-up
 * purge takes one a crash left. An end that overtakes the write would miss the file, so it is taken back here: the purge deletes
 * the project before it removes `S`, so a project still there after the write means that removal will find the file.
 * The shell's procedure alone: no `onart` command, MCP action or skill names it.
 * @throws {AppError} `NOT_FOUND` for an unknown frame, one whose container is gone or whose session ended meanwhile; `CONFLICT` (`anonymous`) while no key is held.
 */
export const makeDragFile = ({
  getFrame,
  projects,
  session,
  files,
  names,
}: DragFileDeps): DragFile => {
  // the files of the session last dragged from: a later session's first drag forgets the names of the one before
  const made = new Map<FrameId, string>();
  let madeIn: string | undefined;
  // one call at a time: two frames of one name would both pick it free
  let last: Promise<unknown> = Promise.resolve();
  const dragged = async (id: FrameId): Promise<{ path: PathPair }> => {
    const frame = await getFrame({ id });
    const project = projects.findById(frame.projectId);
    if (project === undefined || !session.isSession(project)) {
      return { path: frame.files.image };
    }
    const folder = session.dragRoot(project);
    if (folder !== madeIn) {
      made.clear();
      madeIn = folder;
    }
    const known = made.get(id);
    if (known !== undefined && (await files.exists(known))) {
      return { path: pathPairFromWindows(known) };
    }
    const { image } = await session.read(frame.files.image.win);
    const extension = extensionOf(frame.files.image.win);
    const name = await pickFreeName(keptBaseName(names, frame), (candidate) =>
      files.exists(joinWindows(folder, `${candidate}${extension}`)),
    );
    const path = joinWindows(folder, `${name}${extension}`);
    await files.writeBytes(path, image);
    if (projects.findById(frame.projectId) === undefined) {
      await files.remove(assertBelow(folder, path));
      requireProject(projects, frame.projectId);
    }
    made.set(id, path);
    return { path: pathPairFromWindows(path) };
  };
  return ({ id }) => {
    const run = last.then(
      () => dragged(id),
      () => dragged(id),
    );
    last = run.catch(() => undefined);
    return run;
  };
};
