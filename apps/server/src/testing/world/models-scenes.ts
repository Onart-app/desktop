/**
 * The scenes of a PC with few or no models: the panel, the gallery's empty step, the first run and the memory popover over a studio
 * that has no Qwen and, for `clean-pc`, no model at all. Both start with the stub unregistered, as in an installed app.
 */
import { waitFor } from '@onart/contracts/testing';

import type { World } from './world.ts';

/** The made-up catalog model `catalog-only` installs: green on the world's 12 GB card, small files. */
const CATALOG_MODEL = 'world-aurora';

/** `clean-pc`: no model is installed, so `models.list` is empty; nothing to prepare. */
export const cleanPcScene = (): Promise<void> => Promise.resolve();

/** `catalog-only`: one catalog model installed in full and no Qwen: it is the only model listed and the default. */
export const catalogOnlyScene = async (world: World): Promise<void> => {
  await world.client.models.download({ targets: [CATALOG_MODEL] });
  await waitFor(
    async () => (await world.client.models.list()).some((model) => model.id === CATALOG_MODEL),
    'the catalog model to be listed',
  );
};
