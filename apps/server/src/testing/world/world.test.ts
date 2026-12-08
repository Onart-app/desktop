import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { HARDWARE_CLASSES, installedTorchOn } from '@onart/core/testing';
import { describe, expect, it } from 'vitest';

import { setHardware } from './hardware-presets.ts';
import { WORLD_FILE } from './run.ts';
import { useWorldKit } from './world-kit.ts';

const kit = useWorldKit();

describe('the test world', () => {
  it(
    'boots a scene on a data dir of its own and serves the SPA, so a live check never touches the user’s data',
    { timeout: 120_000 },
    async () => {
      const { world, info } = await kit.start('empty');
      const dataDir = world.dataDir.toLowerCase();
      expect(homedir().toLowerCase().startsWith(dataDir)).toBe(true);
      expect(existsSync(join(world.dataDir, WORLD_FILE))).toBe(true);
      expect(info.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      const page = await fetch(`${info.url}/app/`);
      expect(page.status).toBe(200);
      expect((await world.client.environment.status()).state).toBe('installed');
    },
  );
});

describe('the cards of a two-card PC', () => {
  it(
    'lists both in the status while the budget stays the first card’s memory, never the sum',
    { timeout: 120_000 },
    async () => {
      const { world } = await kit.start('empty');

      await setHardware(world, HARDWARE_CLASSES.twoCards);

      const status = await world.client.system.status();
      expect(status.cards?.map((card) => card.name)).toEqual([
        'NVIDIA GeForce RTX 3090',
        'NVIDIA GeForce RTX 3080 Ti',
      ]);
      expect(status.gpu).toMatchObject({ totalMb: 24_576 });
      expect(status.hardware?.budgetMb).toBe(24_576);
    },
  );

  it(
    'judges the second card once the user points the engine at it, live',
    { timeout: 120_000 },
    async () => {
      const { world } = await kit.start('empty');
      await setHardware(world, HARDWARE_CLASSES.twoCards);

      await world.client.settings.set({ engine: { flags: ['--cuda-device', '1'] } });

      const status = await world.client.system.status();
      expect(status.gpu).toMatchObject({ name: 'NVIDIA GeForce RTX 3080 Ti', totalMb: 12_288 });
      expect(status.cards?.[0]?.index).toBe(1);
      expect((await world.client.system.hardware({ refresh: true })).budgetMb).toBe(12_288);
    },
  );
});

describe('the hardware classes one after another', () => {
  it(
    'each class reports its own card’s memory as the budget, whatever class came before it',
    { timeout: 120_000 },
    async () => {
      const { world } = await kit.start('empty');
      // a 24 GB NVIDIA card first: its reading stays the last good one unless the next class replaces it
      await setHardware(world, HARDWARE_CLASSES.nvidia24);

      for (const facts of Object.values(HARDWARE_CLASSES)) {
        const report = await setHardware(world, facts);
        expect(report.budgetMb).toBe(installedTorchOn(facts).device?.totalMb ?? null);
      }
    },
  );
});

describe('the helper catalog of a world', () => {
  it(
    'lists the stand-in of a default once, as its own row and present, so a cell of the SPA never shows it twice',
    { timeout: 120_000 },
    async () => {
      const { world } = await kit.start('models');
      const { items } = await world.client.helpers.list({
        filters: { kind: ['upscaler'] },
        installed: false,
        limit: 100,
      });
      const remacri = items.filter((row) => row.file === '4x_foolhardy_Remacri.pth');
      expect(remacri).toHaveLength(1);
      expect(remacri[0]).toMatchObject({ crown: true, state: { state: 'present' } });
      expect(new Set(items.map((row) => row.id)).size).toBe(items.length);
    },
  );
});
