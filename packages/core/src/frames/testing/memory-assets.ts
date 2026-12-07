import { AppError, pathPairFromWindows } from '@onart/contracts';

import { moveRecords } from './frame-rows.ts';

import type { AssetMove, AssetRepository } from '../application/ports.ts';
import type { Asset, AssetId } from '@onart/contracts';

/** An in-memory `AssetRepository`; `rows` is what it keeps. */
export interface MemoryAssets extends AssetRepository {
  readonly rows: Asset[];
  /** The unfinished file moves by asset id (`markMove`); `reparent` clears one. */
  readonly moves: Map<AssetId, AssetMove>;
}

/** Builds an empty `MemoryAssets` that refuses a second asset with the same hash per project. */
export const makeMemoryAssets = (): MemoryAssets => {
  const rows: Asset[] = [];
  const moves = new Map<AssetId, AssetMove>();
  return {
    rows,
    moves,
    ...moveRecords((id) => rows.some((row) => row.id === id), moves, 'asset'),
    listMoves: () =>
      [...moves].flatMap(([id, move]) => {
        const asset = rows.find((row) => row.id === id);
        return asset === undefined ? [] : [{ asset, move }];
      }),
    insert: (asset) => {
      if (rows.some((row) => row.projectId === asset.projectId && row.sha256 === asset.sha256)) {
        throw new AppError('CONFLICT', `The project already has an asset ${asset.sha256}`);
      }
      rows.push(asset);
    },
    findById: (id) => rows.find((row) => row.id === id),
    findByHash: (projectId, sha256) =>
      rows.find((row) => row.projectId === projectId && row.sha256 === sha256),
    listByProject: (projectId) => rows.filter((row) => row.projectId === projectId),
    findByPath: (path) => rows.filter((row) => row.path.win.toLowerCase() === path.toLowerCase()),
    reparent: (id, projectId, path, pending) => {
      const at = rows.findIndex((row) => row.id === id);
      const row = rows[at];
      if (row === undefined) {
        throw new AppError('NOT_FOUND', `No asset ${id}`, { details: { id } });
      }
      if (rows.some((other) => other.projectId === projectId && other.sha256 === row.sha256)) {
        throw new AppError('CONFLICT', `The project already has an asset ${row.sha256}`);
      }
      rows[at] = { ...row, projectId, path: pathPairFromWindows(path) };
      if (pending === undefined) {
        moves.delete(id);
      } else {
        moves.set(id, pending);
      }
    },
    remove: (id) => {
      const at = rows.findIndex((row) => row.id === id);
      if (at >= 0) {
        rows.splice(at, 1);
      }
      moves.delete(id);
    },
  };
};
