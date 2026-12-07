import { layoutBoard } from '@onart/contracts';

import { readBoard } from './read-board.ts';

import type { Project } from '@onart/contracts';
import type { EventBus } from '../../events/index.ts';
import type { BoardRepository } from './ports.ts';
import type { ReadBoardDeps } from './read-board.ts';

/** What releasing a section's notes needs. */
export interface ReleaseNotesDeps extends ReadBoardDeps {
  boards: BoardRepository;
  /** Gets `board.changed` once the notes are on the board. */
  bus: EventBus;
}

/** Frees the notes of a section onto the board. */
export type ReleaseSectionNotes = (project: Project) => void;

/**
 * Builds the step a project's deletion for good takes first: the notes standing in its section go onto the board at the place they
 * stand now (the section's laid-out anchor plus the note's own place), so his text stays where he left it and never goes with the
 * section. A project with no notes costs nothing: the board is laid out only when there is one to free. Run while the project is
 * still open, since the layout reads the open projects.
 */
export const makeReleaseSectionNotes =
  (deps: ReleaseNotesDeps): ReleaseSectionNotes =>
  (project) => {
    const held = deps.boards
      .notes(project.workspaceId)
      .filter((note) => note.projectId === project.id);
    if (held.length === 0) {
      return;
    }
    const laid = layoutBoard(readBoard(deps, project.workspaceId)).notes;
    const writes = held.flatMap((note) => {
      const box = laid.find((one) => one.id === note.id)?.box;
      return box === undefined
        ? []
        : [{ kind: 'note' as const, id: note.id, point: { x: box.x, y: box.y }, projectId: null }];
    });
    if (writes.length > 0) {
      deps.boards.setPlaces(writes);
      deps.bus.publish({
        type: 'board.changed',
        workspaceId: project.workspaceId,
        data: { workspaceId: project.workspaceId },
      });
    }
  };
