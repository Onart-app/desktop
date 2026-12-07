import { describe, expect, it } from 'vitest';

import { eventsOf } from '../studio-world.ts';
import { PRESETS } from './presets.ts';
import { useWorldKit } from './world-kit.ts';

const kit = useWorldKit();

describe('the llama presets of the test world', () => {
  it(
    'publish environment.status once they stand, so an open page redraws',
    { timeout: 120_000 },
    async () => {
      const { world } = await kit.start('empty');
      const before = eventsOf(world.studio, 'environment.status').length;

      const answered = await PRESETS['llama/missing']?.run(world, new URLSearchParams());

      const published = eventsOf(world.studio, 'environment.status');
      expect(published.length).toBeGreaterThan(before);
      expect(published.at(-1)?.data).toMatchObject({ llama: answered });
    },
  );
});
