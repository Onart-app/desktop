import { describe, expect, it } from 'vitest';

import { eventsOf } from '../studio-world.ts';
import { PRESETS } from './presets.ts';
import { useWorldKit } from './world-kit.ts';

const kit = useWorldKit();

describe('the engine install presets of the test world', () => {
  it(
    'install the fake engine through the download chain: its archives are rows, and both presets stand',
    { timeout: 180_000 },
    async () => {
      const { world } = await kit.start('empty');

      const installing = await PRESETS['environment/installing']?.run(world, new URLSearchParams());
      await world.client.environment.cancel();
      await PRESETS['engine/present']?.run(world, new URLSearchParams());

      expect(installing).toMatchObject({ state: 'installing', step: 'packages' });
      expect((await world.client.environment.status()).state).toBe('installed');
      const labels = eventsOf(world.studio, 'engine.download').flatMap((event) =>
        event.type === 'engine.download' ? [event.data.label.what] : [],
      );
      expect(labels).toEqual(expect.arrayContaining(['comfy', 'nodes']));
    },
  );
});
