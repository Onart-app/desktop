import { describe, expect, it } from 'vitest';

import { isNotFound } from './not-found.ts';

describe('isNotFound', () => {
  it('knows the studio’s NOT_FOUND by its code or status, and nothing else', () => {
    expect(isNotFound({ code: 'NOT_FOUND' })).toBe(true);
    expect(isNotFound({ status: 404 })).toBe(true);
    expect(isNotFound({ code: 'INTERNAL_SERVER_ERROR', status: 500 })).toBe(false);
    expect(isNotFound(new Error('x'))).toBe(false);
    expect(isNotFound(null)).toBe(false);
    expect(isNotFound('NOT_FOUND')).toBe(false);
  });
});
