import { AppError } from '@onart/contracts';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';

import { assetFileHandler } from './asset-file.ts';
import { errorResponse, toAppError } from './errors.ts';

import type { Asset } from '@onart/contracts';

describe('assetFileHandler', () => {
  it('answers a read that fails with a path by the one generic line, never the path', async () => {
    const path = String.raw`E:\project\.onart\refs\secret.png`;
    const app = new Hono();
    app.get(
      '/assets/:id',
      assetFileHandler({
        getAsset: () => Promise.resolve({ format: 'png', name: 'mask.png' } as Asset),
        frameBytes: {
          read: () =>
            Promise.reject(new AppError('INTERNAL', `Cannot read ${path}`, { details: { path } })),
        },
      }),
    );
    app.onError((error) => errorResponse(toAppError(error)));

    const answer = await app.request('/assets/ast_0000000000');

    expect(answer.status).toBe(500);
    expect(await answer.text()).not.toContain('secret');
  });
});
