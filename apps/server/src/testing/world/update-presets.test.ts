import { compareVersions, parseVersion } from '@onart/core';
import { describe, expect, it } from 'vitest';

import { runtimeLayout } from '../../runtime-layout.ts';
import { PRESETS } from './presets.ts';
import { useWorldKit } from './world-kit.ts';

const kit = useWorldKit();

describe('the update presets of the test world', () => {
  it(
    'name a release newer than the running version, with its notes, and the running one for `update/current`',
    { timeout: 120_000 },
    async () => {
      const { world } = await kit.start('empty');
      const running = parseVersion(runtimeLayout().version);
      expect(running).toBeDefined();

      await PRESETS['update/newer']?.run(world, new URLSearchParams());
      const newer = (await world.client.update.status()).available;
      const offered = parseVersion(newer?.version ?? '');
      expect(offered === undefined || running === undefined).toBe(false);
      if (offered !== undefined && running !== undefined) {
        expect(compareVersions(offered, running)).toBeGreaterThan(0);
      }
      expect(newer?.notes).not.toBe('');

      await PRESETS['update/current']?.run(world, new URLSearchParams());
      expect((await world.client.update.status()).available).toBeNull();
    },
  );
});
