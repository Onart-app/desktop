import { AppError, isMainFrame } from '@onart/contracts';

import { storedAs } from './frame-rows.ts';

import type { CardPlace, FrameMove, FrameRepository } from '../application/ports.ts';
import type { Frame, FrameId, ProjectId } from '@onart/contracts';

/** The name of a frame's image file without its extension (what the unique index of the SQLite repository keeps). */
export const baseNameOf = (frame: Frame): string =>
  (frame.files.image.win.split('\\').at(-1) ?? '').replace(/\.[^.]+$/, '');

/** True when a row of `rows` has the frame's file name in the frame's project and thread (the unique index of the SQLite one). */
export const namesTaken = (rows: readonly Frame[], frame: Frame): boolean =>
  rows.some(
    (row) =>
      row.projectId === frame.projectId &&
      row.threadId === frame.threadId &&
      baseNameOf(row) === baseNameOf(frame),
  );

/** The fake's `FrameRepository.drop`: the row goes with its place and its recorded move. */
export const dropOver =
  (
    rows: Frame[],
    places: Map<FrameId, number>,
    moves: Map<FrameId, FrameMove>,
  ): FrameRepository['drop'] =>
  (id) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) {
      rows.splice(index, 1);
      places.delete(id);
      moves.delete(id);
    }
  };

/** The index and the stored row of `frame`. @throws {AppError} `NOT_FOUND` when no row has its id. */
export const locateIn = (rows: readonly Frame[], frame: Frame): { index: number; held: Frame } => {
  const index = rows.findIndex((row) => row.id === frame.id);
  const held = rows[index];
  if (held === undefined) {
    throw new AppError('NOT_FOUND', `No frame ${frame.id}`, { details: { id: frame.id } });
  }
  return { index, held };
};

/** What the fake's `relocate` writes besides the row: the places, the recorded moves and the card of the row. */
export interface RelocateParts {
  readonly places: Map<FrameId, number>;
  readonly firstPlace: (projectId: ProjectId) => number;
  readonly moves: Map<FrameId, FrameMove>;
  readonly placeInCard: (id: FrameId, card: CardPlace) => void;
}

/**
 * The fake's `FrameRepository.relocate`: the name is checked first, then the card (when given) is written, then the row, so a refused
 * write changes none of them.
 */
export const relocateOver =
  (
    rows: Frame[],
    { places, firstPlace, moves, placeInCard }: RelocateParts,
  ): FrameRepository['relocate'] =>
  (frame, card) => {
    locateIn(rows, frame);
    if (
      namesTaken(
        rows.filter((row) => row.id !== frame.id),
        frame,
      )
    ) {
      throw new AppError(
        'CONFLICT',
        `The file name ${baseNameOf(frame)} is taken in the new place`,
      );
    }
    if (card !== undefined) {
      placeInCard(frame.id, card);
    }
    const { index, held } = locateIn(rows, frame);
    // a main that stays in its project keeps its place (a restore from the trash); one that comes in stands first
    if (!isMainFrame(held)) {
      places.set(frame.id, 0);
    } else if (held.projectId !== frame.projectId) {
      places.set(frame.id, firstPlace(frame.projectId));
    }
    moves.delete(frame.id);
    rows[index] = storedAs(frame, held);
  };
