import { AppError, JobIdSchema } from '@onart/contracts';

import { errorResponse } from './errors.ts';

import type { LivePreviews } from '@onart/core';
import type { Context } from 'hono';

/**
 * `GET /jobs/:id/preview?rev=N`: the latest live preview of a running job, as the engine made it (a small JPEG or
 * PNG). `rev` is only a cache key for the page (`JobProgress.preview`); the answer is always the latest picture and is
 * never cached. A job id with no preview to serve (not started yet, its engine sends none, or it has just ended: the
 * picture is dropped with the job) is `204 No Content`, not an error, so a page that asks a moment after the end sees
 * no failed request. An id that is not a job id is `NOT_FOUND`. Behind the Host guard like every route; not under
 * `/api`, so an `<img>` needs no client header.
 */
export const jobPreviewHandler =
  (previews: Pick<LivePreviews, 'get'>) =>
  (c: Context): Response => {
    const id = JobIdSchema.safeParse(c.req.param('id'));
    if (!id.success) {
      return errorResponse(new AppError('NOT_FOUND', 'No live preview for this job'));
    }
    const preview = previews.get(id.data);
    if (preview === undefined) {
      return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    }
    return new Response(Buffer.from(preview.bytes), {
      headers: {
        'Content-Type': preview.mime,
        'Content-Length': String(preview.bytes.byteLength),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    });
  };
