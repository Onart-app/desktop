import { AppError } from '@onart/contracts';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';

import { errorResponse, toAppError } from './errors.ts';
import { hubImageHandler } from './hub-image.ts';

import type { HubImageUseCase } from '@onart/core';
import type { Logger } from 'pino';

const KEY = 'a'.repeat(32);

const offline = (): Promise<never> =>
  Promise.reject(
    new AppError('INTERNAL', 'Hugging Face cannot be reached', { details: { reason: 'offline' } }),
  );

const appOver = (images: Partial<HubImageUseCase>) => {
  const log = { warn: vi.fn(), error: vi.fn() };
  const app = new Hono();
  app.get(
    '/hub/images/:key',
    hubImageHandler(
      { preview: offline, original: offline, ownerKey: offline, ...images },
      log as unknown as Logger,
    ),
  );
  app.onError((error) => errorResponse(toAppError(error)));
  return { app, log };
};

describe('GET /hub/images/:key when Hugging Face cannot be reached', () => {
  it.each(['', '?w=256'])('answers 503 and logs a warn, not an error (%s)', async (query) => {
    const { app, log } = appOver({});

    const res = await app.request(`/hub/images/${KEY}${query}`);

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ details: { reason: 'offline' } });
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.error).not.toHaveBeenCalled();
  });

  it.each(['', '?w=256'])(
    'answers a request the browser dropped as cancelled, never as an unexpected error (%s)',
    async (query) => {
      const dropped = (_key: string, _size?: unknown, signal?: AbortSignal): Promise<never> =>
        Promise.reject(signal?.reason instanceof Error ? signal.reason : new Error('aborted'));
      const { app, log } = appOver({ preview: dropped, original: dropped });
      const gone = new AbortController();
      gone.abort();

      const res = await app.request(`/hub/images/${KEY}${query}`, { signal: gone.signal });

      expect(await res.json()).toMatchObject({ code: 'CANCELLED' });
      expect(log.error).not.toHaveBeenCalled();
    },
  );

  it('lets any other failure through to the error handler', async () => {
    const { app } = appOver({ original: () => Promise.reject(new Error('boom')) });

    const res = await app.request(`/hub/images/${KEY}`);

    expect(res.status).toBe(500);
  });
});

describe('GET /hub/images/:key: what the studio answers before and after the use case', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

  it('serves the original with the type its bytes say and a preview as WebP, both cached for a year', async () => {
    const preview = vi.fn(() => Promise.resolve(new Uint8Array([1, 2, 3])));
    const { app } = appOver({
      original: () => Promise.resolve({ type: 'png', bytes: PNG }),
      preview,
    });

    const bare = await app.request(`/hub/images/${KEY}`);
    const sized = await app.request(`/hub/images/${KEY}?w=768`);

    expect([bare.status, bare.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect([sized.status, sized.headers.get('content-type')]).toEqual([200, 'image/webp']);
    expect(sized.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(preview).toHaveBeenCalledWith(KEY, 768, expect.any(AbortSignal));
  });

  // the values are core's parsePreviewSize's, the branches previewSizeOf's (frame-file's test walks them)
  it.each(['?w=512', '?w=', '?w=256&w=768'])(
    'refuses the width %s with 400 before any fetch',
    async (query) => {
      const original = vi.fn(() => Promise.resolve(null));
      const preview = vi.fn(() => Promise.resolve(null));
      const { app } = appOver({ original, preview });

      expect((await app.request(`/hub/images/${KEY}${query}`)).status).toBe(400);
      expect(original).not.toHaveBeenCalled();
      expect(preview).not.toHaveBeenCalled();
    },
  );

  it('is 404 for a key nobody registered and 400 for a malformed one, and never takes a URL from the request', async () => {
    const original = vi.fn(() => Promise.resolve(null));
    const preview = vi.fn(() => Promise.resolve(null));
    const { app } = appOver({ original, preview });

    expect((await app.request(`/hub/images/${KEY}`)).status).toBe(404);
    expect((await app.request(`/hub/images/${KEY}?w=256`)).status).toBe(404);
    expect((await app.request(`/hub/images/${KEY}?url=https://evil.example/x.png`)).status).toBe(
      404,
    );
    original.mockClear();
    preview.mockClear();

    expect((await app.request('/hub/images/not-a-key')).status).toBe(400);
    expect((await app.request('/hub/images/..%2F..%2Fconfig')).status).toBe(400);
    expect(original).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
  });
});
