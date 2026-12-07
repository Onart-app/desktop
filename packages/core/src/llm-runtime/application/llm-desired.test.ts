import { describe, expect, it } from 'vitest';

import { QWEN, world } from '../../testing/llm-runtime-world.ts';
import { resolveDesired } from './llm-desired.ts';

describe('resolveDesired', () => {
  it('starts the model with no more context than its own length, whatever was stored', async () => {
    const w = world({ models: { [QWEN]: { context: 1_048_576 } } });
    const desired = await resolveDesired({
      catalog: w.catalog,
      config: w.config,
      exeExists: () => Promise.resolve(true),
    });

    expect(desired).toMatchObject({ kind: 'studio', target: { context: 262_144 } });
  });
});
