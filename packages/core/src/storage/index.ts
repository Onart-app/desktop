// The storage module: what takes the user's disk (the places, their sizes measured on disk, the drives' room) and the acts that free
// it that are the studio's own (emptying the trashes, by hand and after a period). `apps/server` wires it over infra's folder meter.
export { STORAGE_WALK_BUDGET_MS } from './application/count-run.ts';
export { makeStorageCount, STORAGE_SETTLE_MS } from './application/storage-count.ts';
export type { StorageCount, StorageCountDeps } from './application/storage-count.ts';
export { makeDailyCheck } from './application/daily-check.ts';
export type { DailyCheck } from './application/daily-check.ts';
export { makeTrashActs } from './application/trash-acts.ts';
export type { SweepReport, TrashActs, TrashActsDeps } from './application/trash-acts.ts';
export { makeTrashSweep } from './application/trash-sweep.ts';
export type { TrashSweep, TrashSweepDeps } from './application/trash-sweep.ts';
export type {
  DiskWalker,
  DriveProbe,
  DriveRoom,
  ModelFileList,
  ModelFileRow,
  PlaceList,
  WalkOptions,
  WalkResult,
} from './application/ports.ts';
export { folderKey, placeKey } from './domain/usage.ts';
export type { BuildState, EngineBuild, PlaceSpec } from './domain/usage.ts';
