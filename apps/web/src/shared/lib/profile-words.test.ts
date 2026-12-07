import { describe, expect, it } from 'vitest';

import { profileWord } from './profile-words.ts';

describe('profileWord', () => {
  it('leaves a profile an adapter added to its own label', () => {
    expect(profileWord('poster')).toBeUndefined();
  });
});
