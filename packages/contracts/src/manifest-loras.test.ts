import { describe, expect, it } from 'vitest';

import { HfRepoIdSchema } from './manifest-loras.ts';

describe('HfRepoIdSchema', () => {
  it('refuses a dot part or an extra part, so a repo id never leads out of its folder', () => {
    for (const id of ['./b', 'a/.', '../b', 'a/..', 'a/b/c', '/b']) {
      expect(HfRepoIdSchema.safeParse(id).success, id).toBe(false);
    }
  });
});
