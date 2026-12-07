import { cardIdOf } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { orderProjects, requireWorkspace } from '../../projects/index.ts';

import type { Board, BoardFrame, BoardSection, Frame, WorkspaceId } from '@onart/contracts';
import type { BoardRepository } from './ports.ts';
import type { FrameRepository } from '../../frames/index.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';

/** What reading a board needs. */
export interface ReadBoardDeps {
  boards: Pick<BoardRepository, 'sectionPlaces' | 'cardPlaces' | 'notes'>;
  frames: Pick<FrameRepository, 'list'>;
  projects: Pick<ProjectRepository, 'list' | 'positions'>;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
}

/** The frames a page of `list` is asked for at a time. */
const PAGE = 2000;

/** Every active card's main of a project, in the project's own order (the gallery's). */
const activeMains = (
  frames: Pick<FrameRepository, 'list'>,
  projectId: Frame['projectId'],
): Frame[] => {
  const all: Frame[] = [];
  let cursor: string | undefined;
  do {
    const page = frames.list({
      projectId,
      status: 'active',
      versions: 'main',
      limit: PAGE,
      ...(cursor === undefined ? {} : { cursor }),
    });
    all.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return all;
};

/**
 * The workspace a board is of.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace; `CONFLICT` (`anonymous`) for the anonymous session's, which has no board.
 */
export const requireBoardWorkspace = (
  workspaces: Pick<WorkspaceRepository, 'findById'>,
  id: WorkspaceId,
) => {
  const workspace = requireWorkspace(workspaces, id);
  if (workspace.kind === 'anonymous') {
    throw conflictRefusal('anonymous', 'The anonymous session has no board');
  }
  return workspace;
};

/** A frame as the board lists it: compact, its marks only when set. */
const compact = (frame: Frame, at: BoardFrame['at']): BoardFrame => {
  const card = cardIdOf(frame);
  return {
    id: frame.id,
    ...(card === frame.id ? {} : { cardId: card }),
    w: frame.width,
    h: frame.height,
    ...(frame.vote === undefined ? {} : { vote: frame.vote }),
    ...(frame.favorite === true ? { favorite: true as const } : {}),
    ...(at === undefined ? {} : { at }),
  };
};

/**
 * The board of a workspace: one section per open project in the projects panel's order, holding the project's active cards (the
 * main of each) in its own order, with the places stored for what was moved, and the notes of the sections that are there and of
 * the board.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace; `CONFLICT` (`anonymous`).
 */
export const readBoard = (deps: ReadBoardDeps, workspaceId: WorkspaceId): Board => {
  requireBoardWorkspace(deps.workspaces, workspaceId);
  const own = deps.projects.list().filter((project) => project.workspaceId === workspaceId);
  const sectionPlaces = deps.boards.sectionPlaces();
  const cardPlaces = deps.boards.cardPlaces();
  const sections: BoardSection[] = orderProjects(own, deps.projects.positions()).map((project) => {
    const at = sectionPlaces.get(project.id);
    return {
      projectId: project.id,
      name: project.name,
      ...(at === undefined ? {} : { at }),
      frames: activeMains(deps.frames, project.id).map((frame) =>
        compact(frame, cardPlaces.get(cardIdOf(frame))),
      ),
    };
  });
  const open = new Set(own.map((project) => project.id));
  const notes = deps.boards
    .notes(workspaceId)
    .filter((note) => note.projectId === undefined || open.has(note.projectId));
  return { workspaceId, sections, notes };
};

/** Answers `board.get`. */
export type GetBoard = (input: { workspaceId: WorkspaceId }) => Promise<Board>;

/** Builds `board.get`. */
export const makeGetBoard =
  (deps: ReadBoardDeps): GetBoard =>
  ({ workspaceId }) =>
    Promise.try(() => readBoard(deps, workspaceId));
