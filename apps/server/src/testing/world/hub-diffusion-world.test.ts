import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { useWorldKit } from './world-kit.ts';

const kit = useWorldKit();

const FLUX_REPO = 'fluxsmith/Flux-Finetune-Pro';

describe('the hub-diffusion scene', () => {
  it(
    'installs a bare FLUX finetune with its parts by one press and lists it among the models',
    { timeout: 120_000 },
    async () => {
      const { world } = await kit.start('hub-diffusion');
      const rowOf = async () =>
        (await world.client.models.catalog({ filters: { memory: 'all' } })).items.find(
          (item) => item.hub?.repo === FLUX_REPO && item.hub.state === 'runs',
        );
      await waitFor(async () => (await rowOf()) !== undefined, 'the FLUX finetune to be read');
      const hub = (await rowOf())?.hub;

      const { id } = await world.client.models.install({
        repo: FLUX_REPO,
        revision: hub?.revision ?? '',
      });

      await waitFor(
        async () => (await world.client.models.files({ models: [id] }))[0]?.complete === true,
        'the finetune and its parts to land',
      );
      const [listed] = await world.client.models.files({ models: [id] });
      const chosen = listed?.files.filter((file) => file.variant?.chosen === true) ?? [];
      expect(chosen.map((file) => file.role).toSorted()).toEqual(
        ['diffusion', 'textEncoder', 'textEncoder2', 'vae'].toSorted(),
      );
      // only the chosen variant of each part lands: the others stay offered with no byte on disk (a real fp8 encoder is GBs)
      const others = listed?.files.filter((file) => file.variant?.chosen === false) ?? [];
      expect(others.length).toBeGreaterThan(0);
      expect(others.map((file) => file.status.state)).toEqual(others.map(() => 'missing'));
      expect((await world.client.models.list()).some((model) => model.id === id)).toBe(true);
    },
  );
});
