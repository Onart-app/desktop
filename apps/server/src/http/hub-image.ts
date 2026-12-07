import { AppError } from '@onart/contracts';

import { errorResponse } from './errors.ts';
import { previewSizeOf } from './preview-size.ts';

import type { HubImageUseCase } from '@onart/core';
import type { Context } from 'hono';
import type { Logger } from 'pino';

/** A picture key: the first 32 hex of sha256 of a revision-pinned picture URL. */
const KEY = /^[0-9a-f]{32}$/;

/** The content type of each original the studio serves (the magic bytes decide, never the name). */
const CONTENT_TYPES = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' } as const;

/** A fetch that failed because Hugging Face cannot be reached (offline, timed out): the picture may come later. */
const isOffline = (error: unknown): error is AppError =>
  error instanceof AppError && error.details?.reason === 'offline';

/** A picture's headers; `cache` is the `Cache-Control` (a key's picture never changes, an owner's may). */
const served = (bytes: Uint8Array, contentType: string, cache: string): Response =>
  new Response(Buffer.from(bytes), {
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });

const IMMUTABLE = 'public, max-age=31536000, immutable';

/**
 * The picture of a registered `key` (the WebP of `?w=`, else the original) as a response, or `null` when there is none.
 * `cache` is the response's `Cache-Control`.
 */
export const pictureOf = async (
  images: HubImageUseCase,
  key: string,
  c: Context,
  cache: string,
): Promise<Response | null> => {
  const size = previewSizeOf(c);
  if (size !== undefined) {
    const preview = await images.preview(key, size, c.req.raw.signal);
    return preview === null ? null : served(preview, 'image/webp', cache);
  }
  // the browser dropping the request (the page left, the `<img>` cancelled) ends the fetch when no other page waits for it
  const original = await images.original(key, c.req.raw.signal);
  return original === null ? null : served(original.bytes, CONTENT_TYPES[original.type], cache);
};

const answer = async (images: HubImageUseCase, c: Context): Promise<Response> => {
  const key = c.req.param('key') ?? '';
  if (!KEY.test(key)) {
    return errorResponse(new AppError('INVALID_INPUT', 'Not a picture key'));
  }
  return (
    (await pictureOf(images, key, c, IMMUTABLE)) ??
    errorResponse(new AppError('NOT_FOUND', 'No such picture'))
  );
};

/**
 * `GET /hub/images/:key`: a picture of a Hugging Face LoRA's card. Bare it is the original as the
 * studio fetched it, with the `Content-Type` its bytes say; `?w=256|768|1600` is the studio's own WebP of that long
 * side (the sizes of a frame preview; any other `w` is `INVALID_INPUT`). It is not a proxy: the key is the only input,
 * it must be 32 hex digits (`INVALID_INPUT` otherwise), and only a key the studio itself registered from a Hugging Face
 * answer (or whose file is already kept) gives bytes; any other key, and a body that is no PNG, JPEG or WebP, is 404.
 * No URL ever comes from the request. The key hashes a commit-pinned URL, so the answer is immutable and cached for a
 * year. A picture not yet fetched while Hugging Face is unreachable is 503 (a `warn` in the log, not an error); the
 * browser may ask again. Behind the Host guard like every route; not under `/api`, so an `<img>` needs no client header; open to the phone.
 */
export const hubImageHandler =
  (images: HubImageUseCase, log: Logger) =>
  async (c: Context): Promise<Response> => {
    try {
      return await answer(images, c);
    } catch (error) {
      // the browser dropped the request: nobody reads the answer, and an expected leave is no route error to log
      if (c.req.raw.signal.aborted) {
        return errorResponse(new AppError('CANCELLED', 'The request was dropped'));
      }
      if (isOffline(error)) {
        log.warn({ code: error.code }, error.message);
        return Response.json(error.toPayload(), { status: 503 });
      }
      throw error;
    }
  };
