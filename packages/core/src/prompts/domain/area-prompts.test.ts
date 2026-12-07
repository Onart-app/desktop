import { AREA_KINDS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { areaTextOf, shippedAreaText } from './area-prompts.ts';

describe('the shipped area texts', () => {
  it('name no mark, since the graph marks nothing, and lose to the person’s own text', () => {
    for (const kind of AREA_KINDS) {
      expect(shippedAreaText(kind)).not.toMatch(/marked/i);
    }
    expect(areaTextOf('remove', { areaRemove: 'the same lawn' })).toBe('the same lawn');
  });
});
