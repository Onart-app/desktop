import { describe, expect, it } from 'vitest';

import { isUnknownPartError, unknownPartError } from './unknown-part.ts';

describe('the refusal for a part the memory does not know', () => {
  it('keeps the part’s key out of the words a person reads and in the details', () => {
    const error = unknownPartError('cutout:eb647daf3c70861b');

    expect(error.message).not.toContain('cutout:eb647daf3c70861b');
    expect(error.details).toMatchObject({ key: 'cutout:eb647daf3c70861b' });
    expect(isUnknownPartError(error)).toBe(true);
  });
});
