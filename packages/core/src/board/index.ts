// The board module: one board per workspace, its sections (the projects), the places of what was moved and the notes.
export { makeGetBoard, readBoard } from './application/read-board.ts';
export type { GetBoard, ReadBoardDeps } from './application/read-board.ts';
export { makePlaceBoard, makeUnplaceBoard } from './application/place-board.ts';
export type { PlaceBoard, PlaceBoardDeps, UnplaceBoard } from './application/place-board.ts';
export {
  makeAddBoardNote,
  makeDeleteBoardNote,
  makeEditBoardNote,
} from './application/board-notes.ts';
export type {
  AddBoardNote,
  BoardNoteDeps,
  DeleteBoardNote,
  EditBoardNote,
} from './application/board-notes.ts';
export { makeReleaseSectionNotes } from './application/release-notes.ts';
export type { ReleaseNotesDeps, ReleaseSectionNotes } from './application/release-notes.ts';
export type { BoardRepository, PlaceWrite } from './application/ports.ts';
