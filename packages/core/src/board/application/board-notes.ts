import { AppError } from '@onart/contracts';

import { requireProject } from '../../projects/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { requireBoardWorkspace } from './read-board.ts';

import type {
  BoardNote,
  BoardNoteAddInput,
  BoardNoteDeleteInput,
  BoardNoteEditInput,
  NoteId,
  ProjectId,
  WorkspaceId,
} from '@onart/contracts';
import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { BoardRepository } from './ports.ts';

/** What the note use cases need. */
export interface BoardNoteDeps {
  boards: BoardRepository;
  projects: Pick<ProjectRepository, 'findById'>;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  ids: IdGen;
  clock: Clock;
  /** Gets `board.changed` after every change. */
  bus: EventBus;
}

/** Answers `board.note.add`. */
export type AddBoardNote = (input: BoardNoteAddInput) => Promise<BoardNote>;
/** Answers `board.note.edit`. */
export type EditBoardNote = (input: BoardNoteEditInput) => Promise<BoardNote>;
/** Answers `board.note.delete`. */
export type DeleteBoardNote = (input: BoardNoteDeleteInput) => Promise<BoardNote>;

const changed = (bus: EventBus, workspaceId: WorkspaceId): void => {
  bus.publish({ type: 'board.changed', workspaceId, data: { workspaceId } });
};

/** The note `id` and its workspace. @throws {AppError} `NOT_FOUND`. */
const need = (
  boards: BoardRepository,
  id: NoteId,
): { note: BoardNote; workspaceId: WorkspaceId } => {
  const found = boards.findNote(id);
  if (found === undefined) {
    throw new AppError('NOT_FOUND', `No note ${id}`, { details: { id } });
  }
  return found;
};

/** Checks that a section a note goes into is an open project of the note's workspace. @throws {AppError} `NOT_FOUND`; `INVALID_INPUT`. */
const requireSection = (
  projects: Pick<ProjectRepository, 'findById'>,
  id: ProjectId,
  workspaceId: WorkspaceId,
): void => {
  if (requireProject(projects, id).workspaceId !== workspaceId) {
    throw new AppError('INVALID_INPUT', `Project ${id} is in another workspace`, {
      details: { reason: 'workspaces', id },
    });
  }
};

/**
 * Builds `board.note.add`: a note at a place, in a section (its place relative to it) or on the board; its author is who acts
 * (default `user`).
 * @throws {AppError} `NOT_FOUND` for an unknown workspace or project; `INVALID_INPUT` (`workspaces`) for a project of another
 * workspace; `CONFLICT` (`anonymous`).
 */
export const makeAddBoardNote =
  ({ boards, projects, workspaces, ids, clock, bus }: BoardNoteDeps): AddBoardNote =>
  (input) =>
    Promise.try(() => {
      const { id: workspaceId } = requireBoardWorkspace(workspaces, input.workspaceId);
      if (input.projectId !== undefined) {
        requireSection(projects, input.projectId, workspaceId);
      }
      if (input.id !== undefined && boards.findNote(input.id) !== undefined) {
        throw conflictRefusal('taken', `Note ${input.id} already exists`, { id: input.id });
      }
      const now = clock.now().toISOString();
      const note: BoardNote = {
        id: input.id ?? ids.next('note'),
        ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
        x: input.x,
        y: input.y,
        ...(input.width === undefined ? {} : { width: input.width }),
        text: input.text,
        author: input.author ?? 'user',
        createdAt: now,
        updatedAt: now,
      };
      boards.insertNote(workspaceId, note);
      changed(bus, workspaceId);
      return note;
    });

/** The fields of `edit` that are given, laid over the note (`width: null` and `projectId: null` take theirs away). */
const edited = (note: BoardNote, edit: BoardNoteEditInput, at: string): BoardNote => {
  const { width, projectId, ...rest } = note;
  const nextWidth = edit.width === undefined ? width : (edit.width ?? undefined);
  const nextProject = edit.projectId === undefined ? projectId : (edit.projectId ?? undefined);
  return {
    ...rest,
    ...(nextWidth === undefined ? {} : { width: nextWidth }),
    ...(nextProject === undefined ? {} : { projectId: nextProject }),
    text: edit.text ?? note.text,
    x: edit.x ?? note.x,
    y: edit.y ?? note.y,
    updatedAt: at,
  };
};

/**
 * Builds `board.note.edit`: the fields given change, the rest stay; the author and the creation time never do.
 * @throws {AppError} `NOT_FOUND` for an unknown note or project; `INVALID_INPUT` (`workspaces`) for a project of another workspace.
 */
export const makeEditBoardNote =
  ({ boards, projects, clock, bus }: Omit<BoardNoteDeps, 'ids' | 'workspaces'>): EditBoardNote =>
  (input) =>
    Promise.try(() => {
      const { note, workspaceId } = need(boards, input.id);
      if (typeof input.projectId === 'string') {
        requireSection(projects, input.projectId, workspaceId);
      }
      const next = edited(note, input, clock.now().toISOString());
      boards.updateNote(next);
      changed(bus, workspaceId);
      return next;
    });

/**
 * Builds `board.note.delete`: the note goes and is answered, so adding it back with its text and place undoes the delete.
 * @throws {AppError} `NOT_FOUND`.
 */
export const makeDeleteBoardNote =
  ({ boards, bus }: Pick<BoardNoteDeps, 'boards' | 'bus'>): DeleteBoardNote =>
  ({ id }) =>
    Promise.try(() => {
      const { note, workspaceId } = need(boards, id);
      boards.deleteNote(id);
      changed(bus, workspaceId);
      return note;
    });
