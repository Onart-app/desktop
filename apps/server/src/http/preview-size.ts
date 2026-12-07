import { AppError } from '@onart/contracts';
import { parsePreviewSize, PREVIEW_SIZES } from '@onart/core';

import type { PreviewSize } from '@onart/core';
import type { Context } from 'hono';

/**
 * Reads `?w=` of `GET /files/<id>` and `GET /hub/images/<key>`: absent is `undefined` (the original); one of
 * `PREVIEW_SIZES` is that size.
 * @throws {AppError} `INVALID_INPUT` for any other value, an empty one or a repeated parameter.
 */
export const previewSizeOf = (c: Context): PreviewSize | undefined => {
  const values = c.req.queries('w');
  if (values === undefined) {
    return undefined;
  }
  const size = values.length === 1 ? parsePreviewSize(values[0] ?? '') : undefined;
  if (size === undefined) {
    throw new AppError('INVALID_INPUT', `w must be one of ${PREVIEW_SIZES.join(', ')}`, {
      details: { allowed: [...PREVIEW_SIZES] },
    });
  }
  return size;
};
