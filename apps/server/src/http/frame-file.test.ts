import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { errorResponse, logRouteError, toAppError } from './errors.ts';
import { frameFileHandler, inlineDisposition } from './frame-file.ts';

import type { Frame } from '@onart/contracts';
import type { Logger } from 'pino';

/** A Ukrainian file name as data: the header must carry it as an ASCII fallback and an RFC 5987 name. */
const UKRAINIAN_NAME = 'шуба';

describe('inlineDisposition', () => {
  it('keeps a plain name in both forms', () => {
    expect(inlineDisposition('red-scarf_qwen21_s201.png')).toBe(
      `inline; filename="red-scarf_qwen21_s201.png"; filename*=UTF-8''red-scarf_qwen21_s201.png`,
    );
  });

  it('gives an ASCII fallback and an RFC 5987 name for non-ASCII and awkward characters', () => {
    expect(inlineDisposition(`${UKRAINIAN_NAME} "1" (a)%.png`)).toBe(
      `inline; filename="____ _1_ (a)_.png"; filename*=UTF-8''%D1%88%D1%83%D0%B1%D0%B0%20%221%22%20%28a%29%25.png`,
    );
  });
});

describe('frameFileHandler', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'server-frame-file-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });

  const ID = 'frm_0000000001';
  const warnings: unknown[] = [];

  /** A route over fakes: the PNG and the WebP are plain files in `dir`. */
  const setup = (options: { webp?: boolean; png?: boolean } = {}) => {
    const png = join(dir, 'red-scarf_qwen21_s201.png');
    const webp = join(dir, 'frm_0000000001_256.webp');
    if (options.png !== false) {
      writeFileSync(png, 'PNG-BYTES');
    }
    if (options.webp !== false) {
      writeFileSync(webp, 'WEBP');
    }
    const sizes: number[] = [];
    const formats: string[] = [];
    warnings.length = 0;
    const app = new Hono();
    app.get(
      '/files/:id',
      frameFileHandler({
        getFrame: (input) =>
          input.id === ID
            ? Promise.resolve({
                id: ID,
                files: { image: { win: png, wsl: png } },
              } as unknown as Frame)
            : Promise.reject(new AppError('NOT_FOUND', `No frame ${input.id}`)),
        getPreview: ({ id, size }) => {
          if (id !== ID) {
            return Promise.reject(new AppError('NOT_FOUND', `No frame ${id}`));
          }
          sizes.push(size);
          return Promise.resolve({ path: webp, name: 'red-scarf_qwen21_s201.webp' });
        },
        exportFrame: ({ id, format }) => {
          if (id !== ID) {
            return Promise.reject(new AppError('NOT_FOUND', `No frame ${id}`));
          }
          formats.push(format);
          return Promise.resolve({
            bytes: Buffer.from(`EXPORT-${format}`),
            contentType: `image/${format}`,
            name: `${UKRAINIAN_NAME}.${format === 'jpeg' ? 'jpg' : format}`,
          });
        },
        log: { warn: (...args: unknown[]) => warnings.push(args) } as unknown as Logger,
      }),
    );
    app.onError((error) => errorResponse(toAppError(error)));
    return { app, sizes, formats };
  };

  it('serves the PNG exactly as before when there is no w', async () => {
    const { app, sizes } = setup();

    const response = await app.request(`/files/${ID}`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-disposition')).toContain('red-scarf_qwen21_s201.png');
    expect(await response.text()).toBe('PNG-BYTES');
    expect(sizes).toEqual([]);
  });

  // each size is parsed by core's parsePreviewSize; the route passes the parsed one on
  it('serves a preview as image/webp with the PNG headers', async () => {
    const { app, sizes } = setup();

    const response = await app.request(`/files/${ID}?w=768`);

    expect(response.status).toBe(200);
    expect(sizes).toEqual([768]);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(response.headers.get('content-length')).toBe('4');
    expect(response.headers.get('content-disposition')).toBe(
      `inline; filename="red-scarf_qwen21_s201.webp"; filename*=UTF-8''red-scarf_qwen21_s201.webp`,
    );
    expect(await response.text()).toBe('WEBP');
  });

  it('answers HEAD for a preview with the headers and no body', async () => {
    const { app } = setup();

    const response = await app.request(`/files/${ID}?w=256`, { method: 'HEAD' });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('content-length')).toBe('4');
    expect(await response.text()).toBe('');
  });

  // one row a branch of previewSizeOf: a value core's parser refuses, an empty one, a repeated parameter
  it.each(['300', '', '256&w=768'])('refuses w=%j with 400 and makes nothing', async (w) => {
    const { app, sizes } = setup();

    const response = await app.request(`/files/${ID}?w=${w}`);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'INVALID_INPUT' });
    expect(sizes).toEqual([]);
  });

  it('serves an exported format with the PNG headers, inline by default', async () => {
    const { app, formats } = setup();

    const response = await app.request(`/files/${ID}?format=jpeg`);

    expect(formats).toEqual(['jpeg']);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('content-length')).toBe('11');
    expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(response.headers.get('content-disposition')).toMatch(/^inline; filename="____\.jpg"/u);
    expect(await response.text()).toBe('EXPORT-jpeg');
  });

  it('download=1 makes an attachment with the UTF-8 name, for every kind of answer', async () => {
    const { app } = setup();

    const exported = await app.request(`/files/${ID}?format=webp&download=1`);
    const plain = await app.request(`/files/${ID}?download=1`);
    const preview = await app.request(`/files/${ID}?w=256&download=1`);

    expect(exported.headers.get('content-disposition')).toBe(
      `attachment; filename="____.webp"; filename*=UTF-8''%D1%88%D1%83%D0%B1%D0%B0.webp`,
    );
    expect(plain.headers.get('content-disposition')).toMatch(/^attachment; filename="red-scarf/u);
    expect(preview.headers.get('content-disposition')).toMatch(/^attachment; /u);
  });

  it('answers HEAD for an exported format with the length and no body', async () => {
    const { app } = setup();

    const response = await app.request(`/files/${ID}?format=png`, { method: 'HEAD' });

    expect(response.headers.get('content-length')).toBe('10');
    expect(await response.text()).toBe('');
  });

  // one row a branch: an unknown format, a repeated one, a download that is not 1, w with a format
  it.each(['format=gif', 'format=png&format=webp', 'download=0', 'w=256&format=png'])(
    'refuses %j with 400 and exports nothing',
    async (query) => {
      const { app, formats, sizes } = setup();

      const response = await app.request(`/files/${ID}?${query}`);

      expect(response.status).toBe(400);
      expect(formats).toEqual([]);
      expect(sizes).toEqual([]);
    },
  );

  it('answers 404 and warns when the export finds the PNG gone', async () => {
    const app = new Hono();
    app.get(
      '/files/:id',
      frameFileHandler({
        getFrame: () => Promise.reject(new Error('not called')),
        getPreview: () => Promise.reject(new Error('not called')),
        exportFrame: () =>
          Promise.reject(new AppError('NOT_FOUND', 'x', { details: { path: 'E:\\out\\a.png' } })),
        log: { warn: (...args: unknown[]) => warnings.push(args) } as unknown as Logger,
      }),
    );
    app.onError((error) => errorResponse(toAppError(error)));
    warnings.length = 0;

    const response = await app.request(`/files/${ID}?format=png`);

    expect(response.status).toBe(404);
    expect(warnings).toHaveLength(1);
  });

  it('answers 404 for a frame whose PNG is gone', async () => {
    const { app } = setup({ png: false });

    const bare = await app.request(`/files/${ID}`);

    expect(bare.status).toBe(404);
    expect(warnings).toHaveLength(1);
  });

  it('answers 404 and warns when the preview step finds the PNG gone', async () => {
    const app = new Hono();
    app.get(
      '/files/:id',
      frameFileHandler({
        getFrame: () => Promise.reject(new Error('not called')),
        getPreview: () =>
          Promise.reject(new AppError('NOT_FOUND', 'x', { details: { path: 'E:\\out\\a.png' } })),
        exportFrame: () => Promise.reject(new Error('not called')),
        log: { warn: (...args: unknown[]) => warnings.push(args) } as unknown as Logger,
      }),
    );
    app.onError((error) => errorResponse(toAppError(error)));
    warnings.length = 0;

    const response = await app.request(`/files/${ID}?w=256`);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(warnings).toHaveLength(1);
  });

  it('logs the expected AppError of an unknown frame at warn, never at error, through the app’s own error hook', async () => {
    const { app } = setup();
    const levels: string[] = [];
    const log = {
      warn: () => levels.push('warn'),
      error: () => levels.push('error'),
    } as unknown as Logger;
    app.onError((error) => {
      logRouteError(log, error);
      return errorResponse(toAppError(error));
    });

    for (const query of ['', '?w=256', '?format=png', '?format=png&download=1']) {
      expect((await app.request(`/files/frm_9999999999${query}`)).status).toBe(404);
    }
    expect((await app.request(`/files/${ID}?w=300`)).status).toBe(400);

    expect(levels).toEqual(Array.from({ length: 5 }, () => 'warn'));
  });

  it('answers 404 for an unknown frame with w, without a warning', async () => {
    const { app } = setup();

    const response = await app.request('/files/frm_0000000002?w=256');

    expect(response.status).toBe(404);
    expect(warnings).toHaveLength(0);
  });
});
