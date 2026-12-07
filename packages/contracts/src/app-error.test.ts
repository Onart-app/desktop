import { describe, expect, it } from 'vitest';

import { AppError } from './app-error.ts';

describe('AppError', () => {
  it('crosses a boundary as code, message and details, without the cause', () => {
    const error = new AppError('NOT_FOUND', 'No frame frm_0123456789', {
      details: { id: 'frm_0123456789' },
      cause: new Error('raw sqlite text'),
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.cause).toBeInstanceOf(Error);
    expect(error.toPayload()).toEqual({
      code: 'NOT_FOUND',
      message: 'No frame frm_0123456789',
      details: { id: 'frm_0123456789' },
    });
    expect(new AppError('INTERNAL', 'x').toPayload()).toEqual({ code: 'INTERNAL', message: 'x' });
  });
});
