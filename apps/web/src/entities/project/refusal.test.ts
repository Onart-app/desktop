import { describe, expect, it } from 'vitest';

import { projectRefusalReason } from './refusal.ts';

const refused = (reason: string) =>
  Object.assign(new Error('x'), { code: 'CONFLICT', data: { reason } });

describe('projectRefusalReason', () => {
  it.each(['busy', 'name-taken'])('reads the typed reason %s', (reason) => {
    expect(projectRefusalReason(refused(reason))).toBe(reason);
  });

  it.each([
    ['an unknown reason', refused('moving')],
    ['the sandbox refusal of an older studio', refused('sandbox')],
    ['an error with no data', new Error('boom')],
    ['a non-error', 'x'],
    ['null', null],
  ])('is null for %s', (_label, error) => {
    expect(projectRefusalReason(error)).toBeNull();
  });
});
