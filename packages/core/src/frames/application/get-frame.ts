import { AppError } from '@onart/contracts';

import { queryTerms } from '../domain/frame-query.ts';

import type { AssetRepository, FrameFilter, FramePage, FrameRepository } from './ports.ts';
import type { QueryModel } from '../domain/frame-query.ts';
import type { Asset, AssetId, Frame, FrameId } from '@onart/contracts';

/** What the frame queries need. */
export interface FrameQueryDeps {
  frames: FrameRepository;
}

/** Answers `frames.get`. */
export type GetFrame = (input: { id: FrameId }) => Promise<Frame>;

/** Finds an imported picture by its id (the row behind `GET /assets/<id>`). */
export type GetAsset = (input: { id: AssetId }) => Promise<Asset>;

/**
 * Builds the lookup of an asset's row.
 * @throws {AppError} `NOT_FOUND` when no asset has this id.
 */
export const makeGetAsset =
  ({ assets }: { assets: Pick<AssetRepository, 'findById'> }): GetAsset =>
  ({ id }) =>
    Promise.try(() => {
      const asset = assets.findById(id);
      if (asset === undefined) {
        throw new AppError('NOT_FOUND', `No asset ${id}`, { details: { id } });
      }
      return asset;
    });

/** `frames.list`'s filters: the repository's, with `query` as the typed text, plus `trashed` (only the trashed frames). */
type ListFramesInput = Omit<FrameFilter, 'query'> & {
  readonly trashed?: boolean | undefined;
  readonly query?: string | undefined;
};

/** What `frames.list` needs beside the frames: the models' names, asked at each call (a search matches the name the user reads); none when absent. */
interface ListFramesDeps extends FrameQueryDeps {
  readonly models?: () => readonly QueryModel[];
}

/**
 * Answers `frames.list`: filters and an opaque cursor, newest first. Trashed frames are hidden
 * unless `trashed: true` (or `status: 'trashed'`) asks for them; no `projectId` means every project. One row per card
 * (`versions: 'main'`) unless `versions: 'all'` asks for every version, which is also the default when a `turnId`
 * asks what a turn made.
 */
export type ListFrames = (filter: ListFramesInput) => Promise<FramePage>;

/**
 * Builds the `frames.get` use case.
 * @throws {AppError} `NOT_FOUND` when no frame has this id.
 */
export const makeGetFrame =
  ({ frames }: FrameQueryDeps): GetFrame =>
  ({ id }) =>
    Promise.try(() => {
      const frame = frames.findById(id);
      if (frame === undefined) {
        throw new AppError('NOT_FOUND', `No frame ${id}`, { details: { id } });
      }
      return frame;
    });

/**
 * Builds the `frames.list` use case.
 * @throws {AppError} `INVALID_INPUT` for a cursor the repository did not issue.
 */
export const makeListFrames =
  ({ frames, models }: ListFramesDeps): ListFrames =>
  ({ trashed, query, ...filter }) =>
    Promise.try(() =>
      frames.list({
        ...filter,
        ...(query === undefined ? {} : { query: queryTerms(query, models?.() ?? []) }),
        status: filter.status ?? (trashed === true ? 'trashed' : 'active'),
        versions: filter.versions ?? (filter.turnId === undefined ? 'main' : 'all'),
      }),
    );
