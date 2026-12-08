// The folders module: what lies in the studio's gallery, models and engine folders and the room on their drives, for the
// settings' «Теки» section. `apps/server` wires it over infra's folder meter.
export { FOLDER_REWEIGH_MS, makeFolderFacts } from './application/folder-facts.ts';
export type { FolderFacts, FolderFactsDeps, FolderKey } from './application/folder-facts.ts';
export { makeMoveFolder } from './application/move-folder.ts';
export type {
  FolderKindRow,
  FolderRootRow,
  MoveFolder,
  MoveFolderDeps,
} from './application/move-folder.ts';
export type {
  EngineMove,
  Ends,
  FolderDisk,
  FolderFit,
  FolderMeter,
  FreeSpace,
  MoveJournal,
  MoveJournalEntry,
} from './application/ports.ts';
// The disk usage (`storage`, what takes the disk by kind and drive, and the acts that free it) reaches the core root through this
// barrel, which the root exports whole beside the folders' facts.
export * from '../storage/index.ts';
// The transfer of a studio to another PC (the table of what its two files carry, the gallery's import plan) reaches the root the same way.
export * from '../transfer/index.ts';
