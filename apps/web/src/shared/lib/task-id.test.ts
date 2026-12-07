import { LlmTaskIdSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { newLlmTaskId } from './task-id.ts';

describe('newLlmTaskId', () => {
  it('makes ids the contract accepts, and a new one each time', () => {
    const ids = Array.from({ length: 50 }, () => newLlmTaskId());
    for (const id of ids) {
      expect(LlmTaskIdSchema.safeParse(id).success).toBe(true);
    }
    expect(new Set(ids).size).toBe(50);
  });
});
