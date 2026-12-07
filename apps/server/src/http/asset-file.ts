import { AppError, AssetIdSchema } from '@onart/contracts';

import { serveBytes } from './frame-file.ts';

import type { AssetId } from '@onart/contracts';
import type { FrameBytes, GetAsset } from '@onart/core';
import type { Context } from 'hono';

/** What `GET /assets/:id` needs: the asset lookup and the one reader of stored pictures. */
export interface AssetFileDeps {
  getAsset: GetAsset;
  /** Opens a sealed container for an asset of the anonymous session, per request; reads the file as it lies otherwise. */
  frameBytes: FrameBytes;
}

/**
 * What a failed read of asset `id` answers: never the path the reader's error names. A missing file is `NOT_FOUND` by the id
 * alone; any other failure with a path reaches `onError` as an unexpected error, whose answer is the one generic line.
 */
const unreadable =
  (id: AssetId) =>
  (error: unknown): never => {
    if (!(error instanceof AppError) || error.details?.path === undefined) {
      throw error;
    }
    if (error.code === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', `The file of asset ${id} is missing`, { details: { id } });
    }
    throw new Error(`Cannot read the file of asset ${id}`, { cause: error });
  };

/**
 * `GET /assets/:id`: the picture of an imported reference (the mask a reloaded draft holds, an uploaded circle), as it was
 * stored. The id is validated with `AssetIdSchema` and the bytes come only from the asset's database row, never from the
 * request. An asset of the anonymous session is opened from its sealed container in memory (the reader behind a session
 * frame's `/files/<id>`); the route sits behind the same `sealed` guard, so only the session's own window gets it, with
 * `Cache-Control: no-store`. The type comes from the row's format: a session container's name says nothing of it.
 * @throws {AppError} `INVALID_INPUT` for a malformed id; `NOT_FOUND` for an unknown asset or a file gone from disk.
 */
export const assetFileHandler =
  ({ getAsset, frameBytes }: AssetFileDeps) =>
  async (c: Context): Promise<Response> => {
    const id = AssetIdSchema.safeParse(c.req.param('id'));
    if (!id.success) {
      throw new AppError('INVALID_INPUT', 'Not an asset id');
    }
    const asset = await getAsset({ id: id.data });
    const bytes = await frameBytes.read(asset).catch(unreadable(id.data));
    return serveBytes(c, {
      bytes,
      contentType: `image/${asset.format}`,
      name: asset.name,
    });
  };
