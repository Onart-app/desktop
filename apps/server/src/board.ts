import {
  makeAddBoardNote,
  makeDeleteBoardNote,
  makeEditBoardNote,
  makeGetBoard,
  makePlaceBoard,
  makeUnplaceBoard,
} from '@onart/core';
import { randomIds, systemClock } from '@onart/infra';

import type {
  AddBoardNote,
  BoardNoteDeps,
  DeleteBoardNote,
  EditBoardNote,
  GetBoard,
  MoveFrames,
  PlaceBoard,
  PlaceBoardDeps,
  ReadBoardDeps,
  UnplaceBoard,
} from '@onart/core';

/** The router's board use cases: one board per workspace, its places and its notes. */
export interface BoardRoutes {
  getBoard: GetBoard;
  placeBoard: PlaceBoard;
  unplaceBoard: UnplaceBoard;
  addBoardNote: AddBoardNote;
  editBoardNote: EditBoardNote;
  deleteBoardNote: DeleteBoardNote;
}

/**
 * Wires the board use cases over the stores. Places and notes are rows of `studio.db` and write no file, so they take no frame lock;
 * a frame dropped on another section moves through `moveFrames`, which is the guarded `frames.move` (the gallery-move guard and
 * the frame lock are its own). Every change publishes `board.changed`.
 */
export const buildBoard = (
  context: ReadBoardDeps &
    Pick<PlaceBoardDeps, 'boards' | 'frames' | 'projects' | 'workspaces' | 'bus'>,
  moveFrames: MoveFrames,
): BoardRoutes => {
  const place: PlaceBoardDeps = { ...context, moveFrames };
  const notes: BoardNoteDeps = { ...context, ids: randomIds, clock: systemClock };
  return {
    getBoard: makeGetBoard(context),
    placeBoard: makePlaceBoard(place),
    unplaceBoard: makeUnplaceBoard(place),
    addBoardNote: makeAddBoardNote(notes),
    editBoardNote: makeEditBoardNote(notes),
    deleteBoardNote: makeDeleteBoardNote(notes),
  };
};
